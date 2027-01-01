/* Football Pisale — vanilla JS + Supabase */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const supabase = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const defaultScoringSettings={presence_points:6,goal_points:2,assist_points:1.5,mvp_points:5,penalty_points:2,free_kick_points:2,corner_points:1,own_goal_points:-2,yellow_card_points:-1,red_card_points:-2,clean_sheet_points:1.5,max_points:10};
  const state = {teams:[],players:[],matches:[],events:[],participants:[],monthlySummaries:[],monthlyAwardCounts:new Map(),monthlyAwardSelections:new Map(),monthlyAwardLoadError:null,adminPlayers:[],adminMatches:[],adminEvents:[],adminParticipants:[],selectedMatchParticipantIds:[],scoringSettings:{...defaultScoringSettings},currentMatch:null,currentTeamId:null,currentPlayerId:null,playerFormTeamId:null,playerFormReturnTeamId:null,playerFormReturnProfileId:null,playerHistoryExpanded:false,user:null,role:null,wizardStep:1};
  let loginInProgress=false;
  let matchCreateInProgress=false;
  let playerPhotoObjectUrl=null;
  let deferredInstallPrompt=null;
  let serviceWorkerReadyPromise=null;
  let pushRegistrationState="unknown";
  let pushRegistrationError="";
  let pushSubscriptionAvailable=false;
  let pendingDeleteMatchId="",pendingEditMatchId="";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateLabel = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'}) : "Date inconnue";
  const msg = (el, text, type="") => { if(!el) return; el.textContent=text; el.className=`form-message ${type}`; };
  const toast = text => { const el=$("#toast"); el.textContent=text; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); };
  function setTheme(theme,persist=true){
    const activeTheme=theme==="dark"?"dark":"light";
    document.documentElement.dataset.theme=activeTheme;
    if(persist)localStorage.setItem("fp-theme",activeTheme);
    const label=activeTheme==="dark"?"Activer le thème clair":"Activer le thème sombre";
    ["#theme-toggle","#admin-theme-toggle"].forEach(selector=>{
      const button=$(selector);
      if(!button)return;
      button.textContent=activeTheme==="dark"?"☀":"☾";
      button.title=label;
      button.setAttribute("aria-label",label);
      button.setAttribute("aria-pressed",String(activeTheme==="dark"));
    });
  }
  function toggleTheme(){
    setTheme(document.documentElement.dataset.theme==="dark"?"light":"dark");
  }
  const teamName = id => state.teams.find(t=>t.id===id)?.name || "Équipe";
  const playerName = id => state.adminPlayers.find(p=>p.id===id)?.name || state.players.find(p=>p.id===id)?.name || "Joueur";
  const playerPositions = player => {
    const linked=Array.isArray(player?.player_positions)?player.player_positions.map(item=>item.position).filter(Boolean):[];
    return [...new Set(linked.length?linked:(player?.position?[player.position]:[]))];
  };
  const playerPositionLabel = player => playerPositions(player).join(" · ");
  const pointsFor = p => {
    const rawPoints=Number.isFinite(p.rawPoints)
      ?p.rawPoints
      :(p.goals||0)*state.scoringSettings.goal_points+(p.assists||0)*state.scoringSettings.assist_points+(p.mvp||0)*state.scoringSettings.mvp_points;
    return Math.min(state.scoringSettings.max_points,rawPoints);
  };
  function pointsForEvent(event){
    if(event.event_type==="goal"){
      if(event.goal_type==="own_goal")return state.scoringSettings.own_goal_points;
      const weights={open_play:state.scoringSettings.goal_points,penalty:state.scoringSettings.penalty_points,free_kick:state.scoringSettings.free_kick_points,corner:state.scoringSettings.corner_points};
      return weights[event.goal_type||"open_play"]??state.scoringSettings.goal_points;
    }
    if(event.event_type==="assist")return state.scoringSettings.assist_points;
    if(event.event_type==="yellow_card")return state.scoringSettings.yellow_card_points;
    if(event.event_type==="red_card")return state.scoringSettings.red_card_points;
    if(event.event_type==="clean_sheet")return state.scoringSettings.clean_sheet_points;
    return 0;
  }
  function monthKey(dateValue){
    const match=String(dateValue||"").match(/^(\d{4}-\d{2})-\d{2}$/);
    return match?match[1]:"";
  }
  function currentParisMonthKey(){
    const parts=new Intl.DateTimeFormat("en",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit"}).formatToParts(new Date());
    return `${parts.find(part=>part.type==="year").value}-${parts.find(part=>part.type==="month").value}`;
  }
  function currentParisDateKey(){
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    return `${parts.find(part=>part.type==="year").value}-${parts.find(part=>part.type==="month").value}-${parts.find(part=>part.type==="day").value}`;
  }
  function lastMatchMonthPublicationDate(key){
    const [year,month]=key.split("-").map(Number);
    const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
    let latest=0;
    for(let day=1;day<=lastDay;day++){
      const weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
      if([2,4,6].includes(weekday))latest=day;
    }
    return `${year}-${String(month).padStart(2,"0")}-${String(latest).padStart(2,"0")}`;
  }
  function monthTitle(key){
    const [year,month]=key.split("-").map(Number);
    return new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(Date.UTC(year,month-1,15)));
  }
  function summarizeMonth(key){
    const currentMonth=currentParisMonthKey();
    const currentDate=currentParisDateKey();
    const matches=state.matches.filter(match=>monthKey(match.played_at)===key&&(key!==currentMonth||match.played_at<=currentDate));
    const matchIds=new Set(matches.map(match=>match.id));
    const playerStats=new Map(state.players.map(player=>[player.id,{
      id:player.id,name:player.name,teamId:player.team_id,team:player.teams?.name||teamName(player.team_id),
      goals:0,assists:0,points:0,appearances:new Set()
    }]));
    const eventsByMatch=new Map(),participantsByMatch=new Map();
    state.events.filter(event=>matchIds.has(event.match_id)).forEach(event=>{
      if(!eventsByMatch.has(event.match_id))eventsByMatch.set(event.match_id,[]);
      eventsByMatch.get(event.match_id).push(event);
    });
    state.participants.filter(participant=>matchIds.has(participant.match_id)).forEach(participant=>{
      if(!participantsByMatch.has(participant.match_id))participantsByMatch.set(participant.match_id,[]);
      participantsByMatch.get(participant.match_id).push(participant);
    });
    const teams=new Map();
    let totalGoals=0,totalAssists=0,totalAppearances=0;
    const featuredPlayers=new Set();
    matches.forEach(match=>{
      const events=eventsByMatch.get(match.id)||[];
      const participants=participantsByMatch.get(match.id)||[];
      const [home,away]=scoreFor(match,events);
      totalGoals+=home+away;
      const homeTeam=teams.get(match.home_team_id)||{id:match.home_team_id,name:teamName(match.home_team_id),matches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0};
      const awayTeam=teams.get(match.away_team_id)||{id:match.away_team_id,name:teamName(match.away_team_id),matches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0};
      homeTeam.matches++;homeTeam.goalsFor+=home;homeTeam.goalsAgainst+=away;
      awayTeam.matches++;awayTeam.goalsFor+=away;awayTeam.goalsAgainst+=home;
      if(home===away){homeTeam.draws++;awayTeam.draws++;}
      else if(home>away){homeTeam.wins++;awayTeam.losses++;}
      else{awayTeam.wins++;homeTeam.losses++;}
      teams.set(homeTeam.id,homeTeam);teams.set(awayTeam.id,awayTeam);
      const performances=new Map();
      const addAppearance=playerId=>{
        const player=playerStats.get(playerId);
        if(!player)return null;
        player.appearances.add(match.id);
        featuredPlayers.add(playerId);
        if(!performances.has(playerId))performances.set(playerId,{rawPoints:0});
        return performances.get(playerId);
      };
      events.forEach(event=>{
        const player=addAppearance(event.player_id);
        if(!player)return;
        player.rawPoints+=pointsForEvent(event);
        const stats=playerStats.get(event.player_id);
        if(event.event_type==="goal"&&event.goal_type!=="own_goal")stats.goals++;
        if(event.event_type==="assist"){stats.assists++;totalAssists++;}
      });
      participants.forEach(participant=>{
        const player=addAppearance(participant.player_id);
        if(player)player.rawPoints+=state.scoringSettings.presence_points;
      });
      if(match.mvp_player_id){
        const player=addAppearance(match.mvp_player_id);
        if(player)player.rawPoints+=state.scoringSettings.mvp_points;
      }
      performances.forEach((performance,playerId)=>{
        playerStats.get(playerId).points+=pointsFor({rawPoints:performance.rawPoints});
      });
    });
    const players=[...playerStats.values()].map(player=>({
      ...player,appearances:player.appearances.size,
      overallScore:player.points+player.goals+player.assists
    }));
    totalAppearances=players.reduce((total,player)=>total+player.appearances,0);
    const awardWinners=(selector,requirePositive=false)=>{
      const eligible=players.filter(player=>player.appearances&&( !requirePositive||player[selector]>0));
      if(!eligible.length)return [];
      const highest=Math.max(...eligible.map(player=>player[selector]));
      return eligible.filter(player=>player[selector]===highest).sort((a,b)=>a.name.localeCompare(b.name,"fr"));
    };
    return {
      key,title:monthTitle(key),matches,totalGoals,totalAssists,totalAppearances,playerCount:featuredPlayers.size,
      totalPoints:players.reduce((total,player)=>total+player.points,0),
      teams:[...teams.values()].sort((a,b)=>a.name.localeCompare(b.name,"fr")),
      players:players.filter(player=>player.appearances).sort((a,b)=>b.overallScore-a.overallScore||b.points-a.points||b.goals-a.goals||b.assists-a.assists||a.name.localeCompare(b.name,"fr")),
      awards:{
        bestPlayer:awardWinners("overallScore"),
        goldenBoot:awardWinners("goals",true),
        topAssists:awardWinners("assists",true)
      }
    };
  }
  function refreshMonthlySummaries(){
    const currentMonth=currentParisMonthKey();
    const months=new Set(state.matches.map(match=>monthKey(match.played_at)).filter(key=>key&&key<currentMonth));
    state.monthlyAwardSelections.forEach((selection,key)=>{if(key<currentMonth)months.add(key);});
    months.add(currentMonth);
    state.monthlySummaries=[...months].sort().reverse().map(key=>{
      const summary=summarizeMonth(key);
      summary.isCurrentMonth=key===currentMonth;
      summary.officialSelection=summary.isCurrentMonth?null:state.monthlyAwardSelections.get(key)||null;
      const officialWinners=(ids=[])=>ids.map(id=>summary.players.find(player=>player.id===id)||(()=>{
        const player=state.players.find(item=>item.id===id);
        return player?{id:player.id,name:player.name,teamId:player.team_id,team:player.teams?.name||teamName(player.team_id),goals:0,assists:0,points:0,appearances:0,overallScore:0}:null;
      })()).filter(Boolean);
      summary.officialAwards=summary.officialSelection?{
        bestPlayer:officialWinners(summary.officialSelection.best_player_ids),
        goldenBoot:officialWinners(summary.officialSelection.top_scorer_ids),
        topAssists:officialWinners(summary.officialSelection.top_assister_ids)
      }:null;
      return summary;
    });
    state.monthlyAwardCounts=new Map();
    const awardKeys=["bestPlayer","goldenBoot","topAssists"];
    state.monthlyAwardSelections.forEach((selection,key)=>{
      if(key>=currentMonth)return;
      const awardIds={
        bestPlayer:selection.best_player_ids||[],
        goldenBoot:selection.top_scorer_ids||[],
        topAssists:selection.top_assister_ids||[]
      };
      awardKeys.forEach(awardKey=>awardIds[awardKey].forEach(playerId=>{
        if(!state.monthlyAwardCounts.has(playerId))state.monthlyAwardCounts.set(playerId,{bestPlayer:0,goldenBoot:0,topAssists:0});
        state.monthlyAwardCounts.get(playerId)[awardKey]++;
      }));
    });
  }
  function playerNameWithMonthlyAwards(playerId){
    const counts=state.monthlyAwardCounts.get(playerId);
    const badges=[
      ["bestPlayer","🏆","Meilleur joueur du mois"],
      ["goldenBoot","👟","Meilleur buteur du mois"],
      ["topAssists","🎯","Meilleur passeur du mois"]
    ].filter(([key])=>counts?.[key]>0).map(([key,icon,label])=>{
      const count=counts[key];
      return `<span class="monthly-player-award ${key}" title="${label} : ${count} ${count===1?"fois":"fois"}"><span aria-hidden="true">${icon}</span>${count>1?`<small>×${count}</small>`:""}<span class="visually-hidden">${label}, ${count} ${count===1?"fois":"fois"}</span></span>`;
    }).join("");
    return `<span class="player-name-with-awards">${esc(playerName(playerId))}${badges?`<span class="monthly-player-awards">${badges}</span>`:""}</span>`;
  }
  const footballIcon = (name,className="") => {
    const icons={
      activity:"&#x1F4C8;","arrow-left":"&#x2190;","arrow-left-right":"&#x2194;","arrow-right":"&#x2192;",award:"&#x1F3C5;",
      "calendar-days":"&#x1F4C5;","calendar-range":"&#x1F5D3;&#xFE0F;","chart-no-axes-column-increasing":"&#x1F4CA;",
      "circle-x":"&#x274C;",download:"&#x2B07;&#xFE0F;",eye:"&#x1F441;&#xFE0F;",goal:"&#x26BD;",handshake:"&#x1F91D;",hash:"#",
      house:"&#x1F3E0;",image:"&#x1F5BC;&#xFE0F;",pencil:"&#x270F;&#xFE0F;",plus:"&#xFF0B;",search:"&#x1F50D;",shield:"&#x1F6E1;&#xFE0F;",
      target:"&#x1F3AF;","trash-2":"&#x1F5D1;&#xFE0F;",trophy:"&#x1F3C6;","users-round":"&#x1F465;",save:"&#x1F4BE;"
    };
    return `<span class="football-icon ${esc(className)}" aria-hidden="true">${icons[name]||"&#x26BD;"}</span>`;
  };
  const teamIdentityConfig={
    blue:{className:"team-identity-blue",accent:"#245fb8",text:"#173b73",tint:"#eef4ff",border:"#c9daf5",logo:"assets/cleeteam-crest.png"},
    green:{className:"team-identity-green",accent:"#078b50",text:"#075b36",tint:"#eaf8ef",border:"#bfe4cc",logo:"assets/chateam-crest.png"},
    neutral:{className:"team-identity-neutral",accent:"#58677a",text:"#34445a",tint:"#f1f4f8",border:"#d7dfe8",logo:""}
  };
  const teamIdentityAliases={cleeteam:"blue",clee:"blue",chateam:"green",cha:"green"};
  const safeImageUrl=value=>{
    if(!value)return "";
    try{
      const url=new URL(value,location.href);
      return url.protocol==="https:"||url.origin===location.origin?url.href:"";
    }catch{return "";}
  };
  const imageMarkup=(url,alt,className)=>{
    const src=safeImageUrl(url);
    return src?`<img class="${className}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">`:"";
  };
  const imageWithFallback=(url,alt,className,fallback)=>{
    const image=imageMarkup(url,alt,className);
    return image?`${fallback}${image}`:fallback;
  };
  function teamIdentity(id){
    const team=state.teams.find(item=>item.id===id);
    const alias=String(team?.name||team?.short_name||"").toLocaleLowerCase("fr").replace(/[^a-z0-9]/g,"");
    const colors=teamIdentityConfig[teamIdentityAliases[alias]||"neutral"];
    return {team,...colors,logo:team?.logo_url||colors.logo,icon:colors.logo?"":"shield"};
  }
  function teamIdentityClass(id){
    return teamIdentity(id).className;
  }
  function teamIdentityStyle(id){
    const {accent,text,tint,border}=teamIdentity(id);
    return `--team-accent:${accent};--team-text:${text};--team-tint:${tint};--team-border:${border}`;
  }
  function applyTeamIdentity(element,id){
    if(!element)return;
    element.classList.remove("team-identity-blue","team-identity-green","team-identity-neutral");
    ["--team-accent","--team-text","--team-tint","--team-border"].forEach(property=>element.style.removeProperty(property));
    if(!id)return;
    const identity=teamIdentity(id);
    element.classList.add(identity.className);
    element.style.cssText+=`;${teamIdentityStyle(id)}`;
  }
  function teamBadgeMarkup(id,sizeClass=""){
    const {team,icon,logo,className,accent,text,tint,border}=teamIdentity(id);
    const logoImage=imageMarkup(logo,`${team?.name||"Équipe"} logo`,"team-badge-logo");
    const fallback=icon?footballIcon(icon,"team-badge-icon"):"";
    const symbol=`${fallback}${logoImage}`;
    const identityStyle=`--team-accent:${accent};--team-text:${text};--team-tint:${tint};--team-border:${border}`;
    return `<span class="team-badge ${esc(className)} ${esc(sizeClass)}" style="${identityStyle}" aria-label="${esc(team?.name||"Équipe")}">${symbol}</span>`;
  }
  function playerAvatarMarkup(player,sizeClass=""){
    const fallback=`<span class="player-avatar-fallback">${esc(initials(player?.name))}</span>`;
    const id=player?.team_id;
    return `<span class="player-avatar ${esc(teamIdentityClass(id))} ${esc(sizeClass)}" style="${teamIdentityStyle(id)}">${imageWithFallback(player?.photo_url,`${player?.name||"Joueur"} photo`,"player-avatar-photo",fallback)}</span>`;
  }
  function teamRecord(teamId,matches=state.matches,events=state.events){
    const record={matches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0};
    matches.filter(match=>match.status==="published"&&(match.home_team_id===teamId||match.away_team_id===teamId)).forEach(match=>{
      const [home,away]=scoreFor(match,events);
      const homeSide=match.home_team_id===teamId,forGoals=homeSide?home:away,against=homeSide?away:home;
      record.matches++;record.goalsFor+=forGoals;record.goalsAgainst+=against;
      if(forGoals===against)record.draws++;
      else if(forGoals>against)record.wins++;
      else record.losses++;
    });
    return record;
  }
  function playerMatchStats(playerId,matches=state.matches,events=state.events,participants=state.participants){
    const attendedMatchIds=new Set(participants.filter(participant=>participant.player_id===playerId).map(participant=>participant.match_id));
    return matches.filter(match=>match.status==="published"&&(attendedMatchIds.has(match.id)||match.mvp_player_id===playerId||events.some(event=>event.match_id===match.id&&event.player_id===playerId))).map(match=>{
      const playerEvents=events.filter(event=>event.match_id===match.id&&event.player_id===playerId);
      const goals=playerEvents.filter(event=>event.event_type==="goal"&&event.goal_type!=="own_goal").length;
      const assists=playerEvents.filter(event=>event.event_type==="assist").length;
      const isMvp=match.mvp_player_id===playerId;
      const rawPoints=playerEvents.reduce((total,event)=>total+pointsForEvent(event),0)+(attendedMatchIds.has(match.id)?state.scoringSettings.presence_points:0)+(isMvp?state.scoringSettings.mvp_points:0);
      return {match,goals,assists,points:pointsFor({rawPoints}),isMvp};
    });
  }
  function imageUploadError(error){
    if(error?.message?.includes("Bucket not found"))return "Appliquez la migration supabase/migrations/20261209160000_team_player_profiles.sql pour activer le téléversement des images.";
    return error?.message||"Le téléversement de l'image a échoué.";
  }
  function canvasToBlob(canvas,type,quality){
    return new Promise(resolve=>canvas.toBlob(resolve,type,quality));
  }
  async function compressProfileImage(file){
    let image;
    try{
      image=await createImageBitmap(file);
    }catch(error){
      throw new Error("Impossible de lire cette image. Essayez un autre fichier.");
    }
    try{
      const maxDimension=1280,scale=Math.min(1,maxDimension/Math.max(image.width,image.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(image.width*scale));
      canvas.height=Math.max(1,Math.round(image.height*scale));
      const context=canvas.getContext("2d");
      if(!context)throw new Error("Impossible de préparer la compression de l'image.");
      context.drawImage(image,0,0,canvas.width,canvas.height);
      let blob=await canvasToBlob(canvas,"image/webp",0.82);
      if(!blob||blob.type!=="image/webp"){
        blob=await canvasToBlob(canvas,file.type,file.type==="image/jpeg"?0.82:undefined);
      }
      if(!blob)throw new Error("Impossible de compresser cette image.");
      if(blob.size>5*1024*1024)throw new Error("L'image compressée dépasse la limite de 5 Mo.");
      return blob;
    }finally{
      image.close();
    }
  }
  function profileImageStoragePath(kind,id,url){
    if(!url)return null;
    let imageUrl;
    try{
      imageUrl=new URL(url);
    }catch(error){
      return null;
    }
    const storageOrigin=new URL(cfg.SUPABASE_URL).origin;
    const prefix=`/storage/v1/object/public/football-media/${kind}/${id}/`;
    if(imageUrl.origin!==storageOrigin||!imageUrl.pathname.startsWith(prefix))return null;
    try{
      return decodeURIComponent(imageUrl.pathname.slice(prefix.length));
    }catch(error){
      throw new Error("Le chemin de l'ancienne image est invalide.");
    }
  }
  async function deleteProfileImage(kind,id,url){
    const path=profileImageStoragePath(kind,id,url);
    if(!path)return;
    const {error}=await supabase.storage.from("football-media").remove([`${kind}/${id}/${path}`]);
    if(error)throw error;
  }
  async function uploadProfileImage(kind,id,file){
    if(!file)return null;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024){
      throw new Error("Choisissez une image PNG, JPG ou WebP de 5 Mo maximum.");
    }
    const compressed=await compressProfileImage(file);
    const extension=compressed.type==="image/jpeg"?"jpg":compressed.type.split("/")[1];
    const suffix=typeof window.crypto?.randomUUID==="function"?window.crypto.randomUUID():Math.random().toString(36).slice(2);
    const path=`${kind}/${id}/${Date.now()}-${suffix}.${extension}`;
    const {error}=await supabase.storage.from("football-media").upload(path,compressed,{cacheControl:"3600",contentType:compressed.type,upsert:false});
    if(error)throw error;
    return supabase.storage.from("football-media").getPublicUrl(path).data.publicUrl;
  }
  const friendlyDbError = error => {
    if(error?.code==="23505"){
      if(error.message?.includes("players_team_name_normalized_uidx")) return "Un joueur portant ce nom existe déjà dans cette équipe.";
      if(error.message?.includes("players_team_number_uidx")) return "Ce numéro est déjà utilisé dans cette équipe.";
      return "Cette information existe déjà.";
    }
    if(error?.message?.includes("match participant")) return "Le joueur doit appartenir à l'une des deux équipes du match.";
    if(error?.message?.includes("POTM participant")) return "L'Homme du match doit avoir au moins une statistique dans ce match.";
    if(error?.message?.includes("published match")) return "Seul un brouillon valide peut être publié.";
    if(error?.message?.includes("player with match history")) return "Un joueur ayant un historique de match ne peut pas changer d'équipe.";
    if(error?.message?.includes("clean sheet can only be awarded")) return "Le clean sheet doit être attribué à un joueur d'une équipe qui n'a concédé aucun but.";
    if(error?.message?.includes("clean sheet must belong")) return "Le score ne peut pas être modifié ainsi : un clean sheet déjà enregistré deviendrait invalide.";
    if(error?.message?.includes("Scoring events must belong")) return "Les événements enregistrés doivent concerner un joueur de l'une des deux équipes; vérifiez les cartons et clean sheets.";
    if(error?.message?.includes("Save the final score before recording a clean sheet")) return "Enregistrez d'abord le score final avant d'ajouter un clean sheet.";
    if(error?.message?.includes("Event player must belong to one of the match teams")) return "Le joueur doit appartenir à l'une des deux équipes du match.";
    if(error?.message?.includes("Goal scorer must belong to one of the match teams")) return "Le joueur qui a marqué doit appartenir à l'une des deux équipes du match.";
    if(error?.message?.includes("Unsupported goal type")) return "Appliquez la migration supabase/migrations/20261212120000_own_goal_scoring.sql dans Supabase SQL Editor, puis réessayez.";
    if(/match_participants/i.test(error?.message||"")&&/does not exist|schema cache/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261211111500_match_participants.sql dans Supabase SQL Editor, puis réessayez.";
    if(/own_goal|match_events_goal_details_check/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261212120000_own_goal_scoring.sql dans Supabase SQL Editor, puis réessayez.";
    if(/presence_points/i.test(error?.message||"")&&/does not exist|schema cache/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261215150000_presence_scoring.sql dans Supabase SQL Editor, puis réessayez.";
    if(/expected_home_score|expected_away_score|goal_type|related_goal_id/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261209143000_guided_match_workflow.sql dans Supabase SQL Editor, puis réessayez.";
    if(/(logo_url|photo_url|position)/i.test(error?.message||"")&&/does not exist/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261209160000_team_player_profiles.sql dans Supabase SQL Editor, puis réessayez.";
    return error?.message||"Une erreur est survenue. Réessayez.";
  };

  function showView(name){
    document.body.classList.toggle("public-match-summary",name==="match-detail");
    $$(".view").forEach(v=>v.classList.remove("active"));
    const view=$(`#${name}-view`); if(view) view.classList.add("active");
    const navView=name==="team-detail"?"teams":name==="player-detail"?"players":name==="match-detail"?"matches":name;
    $$(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.view===navView));
    $(".main-nav").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function navigatePublicView(name){
    showView(name);
    if(name==="home"&&sessionStorage.getItem("fp-viewed-match")==="true")window.setTimeout(offerInstallAfterMatch,300);
    const params=new URLSearchParams(location.search);
    if(name==="month-summary"){
      renderMonthSummary(params.get("month"),true);
      return;
    }
    if(["admin","match","team","player","month"].some(key=>params.has(key)))setPublicRoute();
    const titles={home:"Football Pisale | CLEETEAM vs CHATEAM",matches:"Matchs publiés | Football Pisale",teams:"Équipes | Football Pisale",players:"Joueurs | Football Pisale",rankings:"Classement des joueurs | Football Pisale"};
    document.title=titles[name]||titles.home;
    $('meta[name="description"]').content="Résultats, joueurs et statistiques des matchs amicaux Football Pisale.";
  }
  async function loadAll(){
    if(!supabase){ renderSetupNotice(); return false; }
    const [t,p,m,scoring,awardSelections] = await Promise.all([
      supabase.from("teams").select("*").order("name"),
      supabase.from("players").select("*, teams(name), player_positions(position)").order("name"),
      supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name,photo_url,team_id)").eq("status","published").order("played_at",{ascending:false}),
      supabase.from("scoring_settings").select("*").eq("id",true).maybeSingle(),
      supabase.from("monthly_award_selections").select("month_start,best_player_ids,top_scorer_ids,top_assister_ids,confirmed_at")
    ]);
    if(t.error||p.error||m.error){
      console.error(t.error,p.error,m.error);
      renderTeamLoadError();
      toast("Impossible de charger les données. Vérifiez le SQL et les politiques RLS.");
      return false;
    }
    if(awardSelections.error){
      console.error("Unable to load monthly award selections",awardSelections.error);
      state.monthlyAwardLoadError=awardSelections.error;
      state.monthlyAwardSelections=new Map();
      const missingTable=/monthly_award_selections/i.test(awardSelections.error.message||"")&&/does not exist|schema cache/i.test(awardSelections.error.message||"");
      if(state.role==="owner")toast(missingTable
          ?"Appliquez la migration supabase/migrations/20261216150000_monthly_award_selections.sql pour gérer les récompenses officielles."
          :"Impossible de charger les récompenses mensuelles.");
    }else{
      state.monthlyAwardLoadError=null;
      state.monthlyAwardSelections=new Map((awardSelections.data||[]).map(selection=>[monthKey(selection.month_start),selection]).filter(([key])=>key));
    }
    if(scoring.error||!scoring.data){
      console.error("Unable to load scoring settings",scoring.error||new Error("No scoring settings row was returned."));
      toast("Impossible de charger le barème. Appliquez la migration des règles de notation.");
    }else{
      state.scoringSettings={...defaultScoringSettings};
      Object.keys(defaultScoringSettings).forEach(key=>{
        const value=Number(scoring.data[key]);
        if(Number.isFinite(value))state.scoringSettings[key]=value;
      });
    }
    state.teams=t.data||[]; state.players=p.data||[]; state.matches=m.data||[];
    const publishedIds=state.matches.map(match=>match.id);
    if(publishedIds.length){
      const [events,participants]=await Promise.all([
        supabase.from("match_events").select("*").in("match_id",publishedIds).order("created_at",{ascending:true}),
        supabase.from("match_participants").select("*").in("match_id",publishedIds)
      ]);
      if(events.error){console.error(events.error);renderTeamLoadError();toast("Impossible de charger les statistiques publiées.");return false;}
      state.events=events.data||[];
      if(participants.error){
        console.error("Unable to load public match participants",participants.error);
        state.participants=[];
        toast("Appliquez la migration supabase/migrations/20261211112000_public_match_participants.sql pour afficher les matchs joués depuis les présences.");
      }else state.participants=participants.data||[];
    }else{
      state.events=[];
      state.participants=[];
    }
    if(state.user&&state.role){
      const [adminMatches,adminEvents,adminPlayers,adminParticipants]=await Promise.all([
        supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name,photo_url,team_id)").order("played_at",{ascending:false}),
        supabase.from("match_events").select("*").order("created_at",{ascending:true}),
        supabase.from("players").select("*, teams(name), player_positions(position)").order("name"),
        supabase.from("match_participants").select("*")
      ]);
      if(adminMatches.error||adminEvents.error||adminPlayers.error||adminParticipants.error){
        console.error(adminMatches.error,adminEvents.error,adminPlayers.error,adminParticipants.error);
        renderTeamLoadError();
        toast(friendlyDbError(adminParticipants.error||adminMatches.error||adminEvents.error||adminPlayers.error));
        return false;
      }
      state.adminMatches=adminMatches.data||[];
      state.adminEvents=adminEvents.data||[];
      state.adminPlayers=adminPlayers.data||[];
      state.adminParticipants=adminParticipants.data||[];
    }else{
      state.adminMatches=[];
      state.adminEvents=[];
      state.adminPlayers=[];
      state.adminParticipants=[];
      state.selectedMatchParticipantIds=[];
    }
    renderPublic();
    if(state.user&&state.role) renderAdminData();
    return true;
  }
  function renderTeamLoadError(){
    $("#admin-team-result-count").textContent="";
    $("#admin-team-directory").innerHTML='<div class="empty-state team-load-error">Impossible de charger les équipes et leurs statistiques. Vérifiez votre connexion, puis réessayez.<button class="btn btn-outline btn-small" data-retry-team-load>Réessayer</button></div>';
  }
  function renderSetupNotice(){
    $("#recent-matches").innerHTML='<div class="empty-state">Configurez Supabase dans <strong>config.js</strong>, puis exécutez <strong>supabase/schema.sql</strong>.</div>';
    $("#all-matches").innerHTML='<div class="empty-state">Les matchs apparaîtront ici après la configuration de Supabase.</div>';
    $("#featured-match").innerHTML='<div class="hero-score-card"><span class="score-card-top">RÉSULTAT RÉCENT</span><div class="empty-state">Configuration Supabase requise.</div></div>';
    $("#all-teams").innerHTML='<div class="empty-state">Les équipes apparaîtront ici.</div>';
    $("#home-teams").innerHTML='<div class="empty-state">Configuration Supabase requise.</div>';
    $("#all-players").innerHTML='<div class="empty-state">Les joueurs apparaîtront ici.</div>';
    $("#top-players").innerHTML='<div class="empty-state">Aucune statistique disponible.</div>';
    $("#ranking-body").innerHTML='<tr><td colspan="5" class="empty-state">Configuration Supabase requise.</td></tr>';
    ["stat-matches","stat-goals","stat-assists","stat-players"].forEach(id=>$("#"+id).textContent="—");
  }
  function aggregate(){
    const stats=state.players.map(p=>({id:p.id,name:p.name,team:p.teams?.name||teamName(p.team_id),goals:0,assists:0,mvp:0,yellowCards:0,redCards:0,cleanSheets:0,rawPoints:0}));
    const map=new Map(stats.map(p=>[p.id,p]));
    state.events.forEach(event=>{
      const player=map.get(event.player_id);if(!player)return;
      player.rawPoints+=pointsForEvent(event);
      if(event.event_type==="goal"&&event.goal_type!=="own_goal")player.goals++;
      else if(event.event_type==="assist")player.assists++;
      else if(event.event_type==="yellow_card")player.yellowCards++;
      else if(event.event_type==="red_card")player.redCards++;
      else if(event.event_type==="clean_sheet")player.cleanSheets++;
    });
    state.participants.forEach(participant=>{
      const player=map.get(participant.player_id);
      if(player)player.rawPoints+=state.scoringSettings.presence_points;
    });
    state.matches.forEach(match=>{const player=map.get(match.mvp_player_id);if(player){player.mvp++;player.rawPoints+=state.scoringSettings.mvp_points;}});
    return stats.sort((a,b)=>pointsFor(b)-pointsFor(a)||b.mvp-a.mvp||a.name.localeCompare(b.name));
  }
  function matchEvents(matchId,events=state.events){return events.filter(e=>e.match_id===matchId);}
  function goalCreditedTeamId(goal,match,players){
    const scorerTeamId=players.get(goal.player_id)?.team_id;
    if(goal.goal_type!=="own_goal")return scorerTeamId;
    if(scorerTeamId===match.home_team_id)return match.away_team_id;
    if(scorerTeamId===match.away_team_id)return match.home_team_id;
    return null;
  }
  function scoreFor(match,events=state.events){
    const players=new Map([...state.players,...state.adminPlayers].map(player=>[player.id,player]));
    const score=[0,0];
    const goals=matchEvents(match.id,events).filter(event=>event.event_type==="goal");
    if(goals.some(goal=>!players.get(goal.player_id)?.team_id)&&Number.isInteger(match.expected_home_score)&&Number.isInteger(match.expected_away_score)){
      return [match.expected_home_score,match.expected_away_score];
    }
    goals.forEach(goal=>{
      const creditedTeamId=goalCreditedTeamId(goal,match,players);
      if(creditedTeamId===match.home_team_id)score[0]++;
      else if(creditedTeamId===match.away_team_id)score[1]++;
    });
    return score;
  }
  const goalTypes=[["open_play","Jeu ouvert"],["penalty","Penalty"],["free_kick","Coup franc"],["corner","Corner"],["own_goal","Contre son camp"]];
  const goalTypeLabel=type=>goalTypes.find(([value])=>value===type)?.[1]||"Type non renseigné";
  const goalEventLabel=goal=>goal.goal_type==="own_goal"?"But contre son camp":`But · ${goalTypeLabel(goal.goal_type)}`;
  const matchEventLabels={yellow_card:"Carton jaune",red_card:"Carton rouge",clean_sheet:"Clean sheet"};
  const wizardScore=()=>[$("#score-home").value===""?NaN:Number($("#score-home").value),$("#score-away").value===""?NaN:Number($("#score-away").value)];
  const matchGoalEvents=(matchId,events=state.adminEvents)=>matchEvents(matchId,events).filter(event=>event.event_type==="goal");
  const assistsForGoal=(goal,events=state.adminEvents)=>events.find(event=>event.event_type==="assist"&&event.related_goal_id===goal.id);
  const initials=name=>String(name||"FP").trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();
  function teamLinkMarkup(id){return `<a class="match-team-link ${teamIdentityClass(id)}" style="${teamIdentityStyle(id)}" href="?team=${encodeURIComponent(id)}" data-team="${esc(id)}">${teamBadgeMarkup(id)}<strong>${esc(teamName(id))}</strong></a>`;}
  function matchUrl(id){const url=new URL("/api/match-preview",location.origin);url.searchParams.set("matchId",id);url.searchParams.set("preview","3");return url.toString();}
  function matchStatusUrl(id){const url=new URL(matchUrl(id));url.searchParams.set("status","1");return url.toString();}
  function monthSummaryUrl(key){const url=new URL("/api/month-preview",location.origin);url.searchParams.set("month",key);url.searchParams.set("preview","2");return url.toString();}
  function setPublicRoute(key="",id="",push=true){
    const url=new URL(location.href);
    ["admin","match","team","player","month"].forEach(param=>url.searchParams.delete(param));
    if(key)url.searchParams.set(key,id);
    url.hash="";
    if(push)history.pushState({publicRoute:key},"",url);
    else history.replaceState({publicRoute:key},"",url);
  }
  function matchMarkup(match,featured=false){
    const [home,away]=scoreFor(match);
    const result=home===away?"Match nul":home>away?`${teamName(match.home_team_id)} vainqueur`:`${teamName(match.away_team_id)} vainqueur`;
    return `<article class="match-card${featured?" featured-match-card":""}"><div class="match-card-meta"><span class="match-status-pill">TERMINÉ</span><span>${dateLabel(match.played_at)}${match.venue?` · ${esc(match.venue)}`:""}</span></div><div class="match-scoreboard">${teamLinkMarkup(match.home_team_id)}<div class="score-display"><strong>${home}<i>–</i>${away}</strong><small>${esc(result)}</small></div>${teamLinkMarkup(match.away_team_id)}</div><div class="match-card-footer"><span>${match.mvp?.name?`${footballIcon("trophy","match-award-icon")} Homme du match : ${match.mvp_player_id?playerNameWithMonthlyAwards(match.mvp_player_id):esc(match.mvp.name)}`:"Match amical"}</span><a class="match-detail-link" href="?match=${encodeURIComponent(match.id)}" data-match="${esc(match.id)}">Fiche du match <span aria-hidden="true">→</span></a></div></article>`;
  }
  function publicTeamCard(team,detailedStats=false){
    const roster=state.players.filter(player=>player.active&&player.team_id===team.id);
    const record=teamRecord(team.id);
    const stats=detailedStats
      ? `<span><strong>${roster.length}</strong><small>Joueurs</small></span><span><strong>${record.matches}</strong><small>Matchs</small></span><span><strong>${record.wins}V · ${record.draws}N · ${record.losses}D</strong><small>Victoires · Nuls · Défaites</small></span>`
      : `<span><strong>${roster.length}</strong> joueurs</span><span><strong>${record.matches}</strong> matchs</span><span><strong>${record.wins}V · ${record.draws}N · ${record.losses}D</strong></span>`;
    return `<article class="public-team-card ${teamIdentityClass(team.id)}" style="${teamIdentityStyle(team.id)}"><button class="team-card-main" data-team="${esc(team.id)}">${teamBadgeMarkup(team.id,"team-badge-large")}<span><strong>${esc(team.name)}</strong><small>${esc(team.short_name||"Équipe")}</small></span><span class="team-card-arrow" aria-hidden="true">↗</span></button><div class="team-card-stats">${stats}</div></article>`;
  }
  function renderPlayerDirectory(){
    const search=$("#public-player-search").value.trim().toLocaleLowerCase("fr");
    const teamFilter=$("#public-player-team-filter")?.value||"";
    const stats=aggregate();
    const visible=state.players.filter(player=>player.active&&(!teamFilter||player.team_id===teamFilter)&&(!search||player.name.toLocaleLowerCase("fr").includes(search)||teamName(player.team_id).toLocaleLowerCase("fr").includes(search)));
    $("#all-players").innerHTML=visible.length?visible.map(player=>{
      const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0,mvp:0};
      return `<button class="player-card public-player-card ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}" data-player="${esc(player.id)}">${playerAvatarMarkup(player)}<span class="player-card-copy"><strong>${playerNameWithMonthlyAwards(player.id)}</strong><small>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}${playerPositionLabel(player)?` · ${esc(playerPositionLabel(player))}`:""}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""}</small></span><span class="player-card-goals"><strong>${performance.goals}</strong><small>BUTS</small></span><span class="player-card-record">${performance.assists} passe${performance.assists===1?"":"s"}</span></button>`;
    }).join(""):'<div class="empty-state">Aucun joueur ne correspond à cette recherche.</div>';
  }
  function renderRankings(stats=aggregate()){
    const sortBy=$("#ranking-sort").value==="assists"?"assists":"goals";
    const tieBreakBy=sortBy==="goals"?"assists":"goals";
    const ranked=[...stats].sort((a,b)=>b[sortBy]-a[sortBy]||b[tieBreakBy]-a[tieBreakBy]||a.name.localeCompare(b.name,"fr"));
    $("#ranking-body").innerHTML=ranked.length?ranked.map((player,index)=>{
      const teamId=state.players.find(item=>item.id===player.id)?.team_id;
      return `<tr class="${teamIdentityClass(teamId)}" style="${teamIdentityStyle(teamId)}"><td>${index+1}</td><td><strong class="player-name">${playerNameWithMonthlyAwards(player.id)}</strong></td><td>${teamBadgeMarkup(teamId,"team-badge-small")} ${esc(player.team)}</td><td class="ranking-goal-count"><strong>${player.goals}</strong></td><td>${player.assists}</td></tr>`;
    }).join(""):'<tr><td colspan="5" class="empty-state">Aucune statistique disponible.</td></tr>';
  }
  function renderPublic(){
    refreshMonthlySummaries();
    const stats=aggregate(), goals=stats.reduce((n,p)=>n+p.goals,0), assists=stats.reduce((n,p)=>n+p.assists,0);
    $("#stat-matches").textContent=state.matches.length; $("#stat-goals").textContent=goals; $("#stat-assists").textContent=assists; $("#stat-players").textContent=state.players.length;
    $("#public-match-count").textContent=state.matches.length;
    $("#public-team-count").textContent=state.teams.length;
    $("#last-updated").textContent="Mis à jour : "+new Date().toLocaleDateString("fr-FR");
    $("#featured-match").innerHTML=state.matches.length?matchMarkup(state.matches[0],true):'<div class="hero-score-card"><span class="score-card-top">RÉSULTAT RÉCENT</span><div class="empty-state">Les résultats apparaîtront ici après le premier match publié.</div></div>';
    $("#recent-matches").innerHTML=state.matches.length?state.matches.slice(0,3).map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#all-matches").innerHTML=state.matches.length?state.matches.map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    const topGoalScorers=[...stats].sort((a,b)=>b.goals-a.goals||b.assists-a.assists||b.mvp-a.mvp||a.name.localeCompare(b.name,"fr"));
    $("#top-players").innerHTML=topGoalScorers.length?topGoalScorers.slice(0,5).map((p,i)=>{const teamId=state.players.find(player=>player.id===p.id)?.team_id;return `<div class="leader-row ${teamIdentityClass(teamId)}" style="${teamIdentityStyle(teamId)}"><span class="rank-number">${i+1}</span><span class="leader-name">${playerNameWithMonthlyAwards(p.id)}<small>${teamBadgeMarkup(teamId,"team-badge-small")} ${esc(p.team)} · ${p.goals} buts · ${p.assists} passes</small></span><strong class="leader-score">${p.goals}</strong></div>`;}).join(""):'<div class="empty-state">Ajoutez les joueurs et les statistiques pour commencer.</div>';
    $("#home-teams").innerHTML=state.teams.slice(0,3).map(team=>publicTeamCard(team)).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    $("#all-teams").innerHTML=state.teams.map(team=>publicTeamCard(team,true)).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    const teamFilter=$("#public-player-team-filter");
    if(teamFilter){
      const selected=teamFilter.value;
      teamFilter.innerHTML='<option value="">Toutes les équipes</option>'+state.teams.map(team=>`<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("");
      teamFilter.value=state.teams.some(team=>team.id===selected)?selected:"";
    }
    renderPlayerDirectory();
    renderRankings(stats);
    if($("#month-summary-view").classList.contains("active"))renderMonthSummary(new URLSearchParams(location.search).get("month"));
  }
  function renderMonthlyAwardCard(summary,key,label,icon,details){
    const official=!!summary.officialAwards&&!summary.isCurrentMonth;
    const winners=official?summary.officialAwards[key]:summary.awards[key];
    const status=state.monthlyAwardLoadError&&!summary.isCurrentMonth
      ?"Statut officiel indisponible"
      :summary.isCurrentMonth
      ?key==="bestPlayer"?"Candidat actuel":"En tête actuellement"
      :official?"Officiel":"Candidat à confirmer";
    const emptyText=official?"Aucun joueur sélectionné.":"Aucun candidat pour le moment.";
    return `<article class="monthly-award-card ${key}${official?" official":""}"><div class="monthly-award-heading">${footballIcon(icon)}<span>${esc(label)}</span></div><span class="monthly-award-status${official?" official":""}">${esc(status)}</span>${winners.length?`<ul>${winners.map(player=>`<li><strong>${playerNameWithMonthlyAwards(player.id)}</strong><small>${esc(details(player))}</small></li>`).join("")}</ul>`:`<p class="monthly-award-empty">${emptyText}</p>`}</article>`;
  }
  function renderMonthlyAwardConfirmation(summary){
    if(summary.isCurrentMonth||state.role!=="owner")return "";
    if(state.monthlyAwardLoadError)return "";
    const awardFields=[
      {key:"bestPlayer",label:"Joueur du mois",column:"best_player_ids"},
      {key:"goldenBoot",label:"Meilleur buteur du mois",column:"top_scorer_ids"},
      {key:"topAssists",label:"Meilleur passeur du mois",column:"top_assister_ids"}
    ];
    const controls=awardFields.map(field=>{
      const selected=new Set(summary.officialSelection?.[field.column]||summary.awards[field.key].map(player=>player.id));
      const options=summary.players.map(player=>`<option value="${esc(player.id)}" ${selected.has(player.id)?"selected":""}>${esc(player.name)} · ${esc(player.team)}</option>`).join("");
      return `<label class="monthly-award-select">${esc(field.label)}<select multiple size="${Math.min(Math.max(summary.players.length,2),5)}" data-month-award="${field.key}" aria-label="Sélectionner un ou plusieurs gagnants : ${esc(field.label)}">${options||'<option disabled>Aucun joueur disponible</option>'}</select><small>Vous pouvez sélectionner plusieurs joueurs en cas d’égalité.</small></label>`;
    }).join("");
    const confirmedAt=summary.officialSelection?.confirmed_at;
    const confirmationLabel=confirmedAt
      ?`Récompenses confirmées le ${new Date(confirmedAt).toLocaleDateString("fr-FR")}.`
      :"Les candidats sont des suggestions; les récompenses restent non officielles jusqu’à confirmation.";
    return `<section class="monthly-award-confirmation"><div class="monthly-section-heading"><span class="eyebrow">RÉSERVÉ AU PROPRIÉTAIRE</span><h3>Confirmer les récompenses officielles</h3><p>${confirmationLabel}</p></div><div class="monthly-award-select-grid">${controls}</div><div class="monthly-award-confirmation-actions"><button class="btn btn-primary" type="button" data-confirm-monthly-awards="${esc(summary.key)}">${summary.officialSelection?"Mettre à jour les récompenses":"Confirmer les récompenses"}</button><p id="monthly-award-status" class="form-message" role="status"></p></div></section>`;
  }
  function renderMonthSummary(requestedMonth="",pushHistory=false){
    const select=$("#month-summary-month");
    const content=$("#month-summary-content");
    const options=state.monthlySummaries.map(summary=>`<option value="${esc(summary.key)}">${esc(summary.title)}${summary.isCurrentMonth?" · En cours":""}</option>`).join("");
    select.innerHTML=options||'<option value="">Aucun mois terminé</option>';
    select.disabled=!options;
    const summary=state.monthlySummaries.find(item=>item.key===requestedMonth)||state.monthlySummaries[0];
    if(!summary){
      content.innerHTML='<div class="panel monthly-empty-state"><span class="monthly-empty-icon" aria-hidden="true">⚽</span><h3>Aucun résumé disponible</h3><p>Les résumés apparaîtront ici après le chargement des matchs publiés.</p></div>';
      if(pushHistory)setPublicRoute("month","none");
      document.title="Résumé du mois | Football Pisale";
      $('meta[name="description"]').content="Les statistiques mensuelles et les récompenses des joueurs de Football Pisale.";
      return;
    }
    select.value=summary.key;
    if(pushHistory)setPublicRoute("month",summary.key);
    else if(new URLSearchParams(location.search).has("month")&&requestedMonth!==summary.key)setPublicRoute("month",summary.key,false);
    const formatPoints=value=>value.toFixed(1).replace(/\.0$/,"").replace(".",",");
    const awardCards=[
      renderMonthlyAwardCard(summary,"bestPlayer","Joueur du mois","trophy",player=>`${player.overallScore} points combinés · ${formatPoints(player.points)} pts de match · ${player.goals} buts · ${player.assists} passes`),
      renderMonthlyAwardCard(summary,"goldenBoot","Meilleur buteur","goal",player=>`${player.goals} but${player.goals===1?"":"s"}`),
      renderMonthlyAwardCard(summary,"topAssists","Meilleur passeur","target",player=>`${player.assists} passe${player.assists===1?"":"s"} décisive${player.assists===1?"":"s"}`)
    ].join("");
    const teamRows=summary.teams.map(team=>`<tr><td><strong>${esc(team.name)}</strong></td><td>${team.matches}</td><td>${team.wins}</td><td>${team.draws}</td><td>${team.losses}</td><td>${team.goalsFor}</td><td>${team.goalsAgainst}</td></tr>`).join("");
    const playerRows=summary.players.map((player,index)=>`<tr><td>${index+1}</td><td><strong>${playerNameWithMonthlyAwards(player.id)}</strong></td><td>${esc(player.team)}</td><td>${player.overallScore}</td><td>${formatPoints(player.points)}</td><td>${player.goals}</td><td>${player.assists}</td><td>${player.appearances}</td></tr>`).join("");
    const matches=summary.matches.map(match=>matchMarkup(match)).join("");
    const periodNote=summary.isCurrentMonth?`Données publiées jusqu’au ${dateLabel(currentParisDateKey())}.`:"Bilan final du mois.";
    const awardHeading=summary.isCurrentMonth?"Candidats actuels":summary.officialSelection?"Récompenses officielles":"Candidats en attente de confirmation";
    const awardDescription=state.monthlyAwardLoadError
      ?"Les candidats affichés restent provisoires; le statut des récompenses officielles ne peut pas être vérifié."
      :summary.isCurrentMonth
        ?"Classement provisoire basé sur les matchs publiés à ce jour; aucune récompense n’est officialisée pendant le mois en cours."
        :summary.officialSelection
        ?"Sélections confirmées par le propriétaire."
        :"Ces candidats sont provisoires. Seul le propriétaire peut confirmer les récompenses officielles.";
    const confirmation=renderMonthlyAwardConfirmation(summary);
    const publicationDate=lastMatchMonthPublicationDate(summary.key);
    const publicationAdmin=state.role==="owner"
      ?`<section class="panel monthly-publication-panel"><div><span class="eyebrow">PUBLICATION ADMINISTRATEUR</span><h3>Date prévue : ${dateLabel(publicationDate)}</h3><p>Publier le bilan déclenche la campagne notification mensuelle une seule fois.</p></div><button type="button" class="btn btn-primary" data-publish-monthly-summary="${esc(summary.key)}">Publier le bilan mensuel</button></section>`
      :"";
    const shareUrl=monthSummaryUrl(summary.key);
    const shareText=`Résumé de ${summary.title} · ${summary.matches.length} matchs, ${summary.totalGoals} buts, ${summary.totalAssists} passes décisives · ${shareUrl}`;
    const whatsappUrl=`https://wa.me/?text=${encodeURIComponent(shareText)}`;
    const shareActions=`<section class="panel monthly-share-panel"><div><span class="eyebrow">PARTAGER LE BILAN</span><p>Partagez le résumé de ${esc(summary.title)}.</p></div><div class="monthly-share-actions"><button class="btn btn-outline btn-small" type="button" data-copy-month-summary="${esc(summary.key)}">Copier le lien</button><a class="btn btn-whatsapp" href="${esc(whatsappUrl)}" target="_blank" rel="noopener noreferrer">Partager sur WhatsApp</a></div><p id="month-share-status" class="form-message" role="status"></p></section>`;
    const migrationWarning=state.monthlyAwardLoadError
      ?'<div class="monthly-award-error" role="alert">Le statut des récompenses officielles n’a pas pu être chargé. Vérifiez la connexion et appliquez la migration <code>20261216150000_monthly_award_selections.sql</code>, puis rechargez la page.</div>'
      :"";
    content.innerHTML=`<p class="monthly-period-note">${periodNote}</p>${publicationAdmin}${migrationWarning}${shareActions}<section class="monthly-summary-stats" aria-label="Statistiques du mois"><article><span>${footballIcon("calendar-days")}</span><strong>${summary.matches.length}</strong><small>Matchs joués</small></article><article><span>${footballIcon("goal")}</span><strong>${summary.totalGoals}</strong><small>Buts marqués</small></article><article><span>${footballIcon("target")}</span><strong>${summary.totalAssists}</strong><small>Passes décisives</small></article></section><section class="monthly-awards-section"><div class="monthly-section-heading"><span class="eyebrow">LES DISTINCTIONS</span><h3>${awardHeading}</h3><p>${awardDescription}</p></div><div class="monthly-awards-grid">${awardCards}</div>${confirmation}</section><section class="panel monthly-data-panel"><div class="monthly-section-heading"><span class="eyebrow">BILAN DES ÉQUIPES</span><h3>Résultats du mois</h3></div><div class="table-wrap"><table><thead><tr><th>Équipe</th><th>Matchs</th><th>V</th><th>N</th><th>D</th><th>BP</th><th>BC</th></tr></thead><tbody>${teamRows||'<tr><td colspan="7" class="empty-state">Aucun match publié ce mois-ci.</td></tr>'}</tbody></table></div></section><section class="panel monthly-data-panel"><div class="monthly-section-heading"><span class="eyebrow">PERFORMANCES INDIVIDUELLES</span><h3>Classement des joueurs</h3><p>Le meilleur joueur est déterminé par les points de match, les buts et les passes décisives additionnés.</p></div><div class="table-wrap"><table><thead><tr><th>#</th><th>Joueur</th><th>Équipe</th><th>Total</th><th>Pts match</th><th>Buts</th><th>Passes</th><th>Matchs</th></tr></thead><tbody>${playerRows||'<tr><td colspan="8" class="empty-state">Aucune performance enregistrée.</td></tr>'}</tbody></table></div></section><section class="monthly-matches-section"><div class="monthly-section-heading"><span class="eyebrow">RENCONTRES</span><h3>Matchs de ${esc(summary.title)}</h3></div><div class="public-match-grid">${matches||'<div class="empty-state">Aucun match publié ce mois-ci.</div>'}</div></section>`;
    document.title=`Résumé de ${summary.title} | Football Pisale`;
    $('meta[name="description"]').content=`${summary.matches.length} matchs, ${summary.totalGoals} buts, ${summary.totalAssists} passes décisives et les récompenses de ${summary.title}.`;
  }
  async function publishMonthlySummary(key,button){
    if(state.role!=="owner"){
      toast("Seul le propriétaire peut publier le bilan mensuel.");
      return;
    }
    button.disabled=true;
    try{
      const {error}=await supabase.rpc("publish_monthly_summary",{target_month:`${key}-01`});
      if(error){
        toast(friendlyDbError(error));
        return;
      }
      await sendNotificationCampaign("monthly_summary",{month:key});
      toast("Bilan mensuel publié.");
      await renderMonthSummary(key,true);
    }finally{
      button.disabled=false;
    }
  }
  async function confirmMonthlyAwards(key,button){
    if(state.role!=="owner"){
      toast("Seul le propriétaire peut confirmer les récompenses.");
      return;
    }
    const summary=state.monthlySummaries.find(item=>item.key===key);
    if(!summary||summary.isCurrentMonth){
      toast("Les récompenses ne peuvent être confirmées que pour un mois terminé.");
      return;
    }
    const status=$("#monthly-award-status");
    const selectedIds=awardKey=>$$(`[data-month-award="${awardKey}"] option:checked`).map(option=>option.value);
    const selections={
      player_of_month_ids:selectedIds("bestPlayer"),
      top_scorer_ids:selectedIds("goldenBoot"),
      top_assister_ids:selectedIds("topAssists")
    };
    const eligible=new Set(summary.players.map(player=>player.id));
    if(Object.values(selections).some(ids=>ids.some(id=>!eligible.has(id)))){
      msg(status,"Sélection invalide : choisissez uniquement les joueurs ayant participé à ce mois.","error");
      return;
    }
    button.disabled=true;
    msg(status,"Enregistrement des récompenses…");
    try{
      const {error}=await supabase.rpc("confirm_monthly_awards",{
        target_month:`${key}-01`,
        player_of_month_ids:selections.player_of_month_ids,
        top_scorer_ids:selections.top_scorer_ids,
        top_assister_ids:selections.top_assister_ids
      });
      if(error){
        console.error("Unable to confirm monthly awards",error);
        msg(status,friendlyDbError(error),"error");
        return;
      }
      const reloaded=await loadAll();
      if(!reloaded){
        msg(status,"Les récompenses sont enregistrées, mais les données n’ont pas pu être actualisées. Rechargez la page.","error");
        return;
      }
      toast("Les récompenses officielles ont été confirmées.");
    }catch(error){
      console.error("Unable to confirm monthly awards",error);
      msg(status,error?.message||"Impossible d’enregistrer les récompenses. Réessayez.","error");
    }finally{
      button.disabled=false;
    }
  }
  function openMatch(id,pushHistory=true){
    sessionStorage.setItem("fp-viewed-match","true");
    const match=state.matches.find(item=>item.id===id);
    if(!match){
      $("#match-detail").innerHTML='<article class="public-detail-card"><span class="eyebrow">MATCH INTROUVABLE</span><h2>Ce match n&apos;est pas disponible</h2><p>Le lien peut être invalide ou le match n&apos;est pas publié.</p></article>';
      showView("match-detail");
      document.title="Match indisponible | Football Pisale";
      if(pushHistory)setPublicRoute("match",id);
      return;
    }
    recordMatchView(match.id);
    const [home,away]=scoreFor(match),events=matchEvents(id);
    const goals=events.filter(event=>event.event_type==="goal"),assists=events.filter(event=>event.event_type==="assist");
    const outcome=home===away?"Match nul":home>away?`${teamName(match.home_team_id)} remporte le match`:`${teamName(match.away_team_id)} remporte le match`;
    const winnerId=home===away?null:home>away?match.home_team_id:match.away_team_id;
    const matchIndex=state.matches.findIndex(item=>item.id===match.id);
    const previousMatch=matchIndex>=0?state.matches[matchIndex+1]:null;
    const shareUrl=matchUrl(match.id);
    const whatsappUrl=`https://wa.me/?text=${encodeURIComponent(`${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)} · ${shareUrl}`)}`;
    const playerPerformances=new Map();
    state.participants.filter(participant=>participant.match_id===id).forEach(participant=>{
      playerPerformances.set(participant.player_id,{goals:[],assists:[],otherEvents:[],rawPoints:state.scoringSettings.presence_points});
    });
    events.forEach(event=>{
      const performance=playerPerformances.get(event.player_id)||{goals:[],assists:[],otherEvents:[],rawPoints:0};
      performance.rawPoints+=pointsForEvent(event);
      if(event.event_type==="goal"&&event.goal_type!=="own_goal")performance.goals.push(event);
      else if(event.event_type==="assist")performance.assists.push(event);
      else performance.otherEvents.push(event);
      playerPerformances.set(event.player_id,performance);
    });
    if(match.mvp_player_id&&!playerPerformances.has(match.mvp_player_id)){
      playerPerformances.set(match.mvp_player_id,{goals:[],assists:[],otherEvents:[],rawPoints:0});
    }
    const mvpPerformanceForRanking=playerPerformances.get(match.mvp_player_id);
    const rawMatchPoints=performance=>performance.rawPoints+(performance===mvpPerformanceForRanking?state.scoringSettings.mvp_points:0);
    const formatMatchPoints=value=>value.toFixed(1).replace(/\.0$/,"").replace(".",",");
    const playerRows=[...playerPerformances]
      .sort(([,a],[,b])=>{
        const aRaw=rawMatchPoints(a),bRaw=rawMatchPoints(b);
        return pointsFor({rawPoints:bRaw})-pointsFor({rawPoints:aRaw})||bRaw-aRaw;
      })
      .filter(([,performance])=>pointsFor({rawPoints:rawMatchPoints(performance)})>=6.5)
      .slice(0,3)
      .map(([playerId,performance])=>{
        const player=state.players.find(item=>item.id===playerId)||state.adminPlayers.find(item=>item.id===playerId);
        const details=[
          ...performance.goals.map(goal=>{
            const assist=assistsForGoal(goal,events);
            return `But (${esc(goalTypeLabel(goal.goal_type))})${assist?` · Passe décisive : ${playerNameWithMonthlyAwards(assist.player_id)}`:""}`;
          }),
          ...performance.assists.map(assist=>{
            const goal=events.find(item=>item.id===assist.related_goal_id&&item.event_type==="goal");
            return `Passe décisive${goal?` · But de : ${playerNameWithMonthlyAwards(goal.player_id)}`:""}`;
          }),
          ...performance.otherEvents.map(event=>{
            const label=event.event_type==="goal"&&event.goal_type==="own_goal"?"But contre son camp":matchEventLabels[event.event_type]||"Événement";
            return esc(label);
          })
        ];
        const rawPoints=performance.rawPoints+(match.mvp_player_id===playerId?state.scoringSettings.mvp_points:0);
        const points=pointsFor({rawPoints}),formattedPoints=formatMatchPoints(points);
        const hasGoalEvent=performance.goals.length||performance.otherEvents.some(event=>event.event_type==="goal");
        return `<div class="match-event-row ${teamIdentityClass(player?.team_id)}" style="${teamIdentityStyle(player?.team_id)}"><span class="match-event-icon">${footballIcon(hasGoalEvent?"goal":"target")}</span><span><button class="inline-profile-link" style="color:var(--team-text)" data-player="${esc(playerId)}">${playerNameWithMonthlyAwards(playerId)}</button><small class="match-event-team">${teamBadgeMarkup(player?.team_id,"team-badge-small")} ${esc(teamName(player?.team_id))}</small>${details.length?`<ul class="match-event-details">${details.map(detail=>`<li>${detail}</li>`).join("")}</ul>`:""}</span><strong>${points>=0?"+":""}${formattedPoints} pts</strong></div>`;
      });
    const mvpPlayer=match.mvp_player_id?(state.players.find(p=>p.id===match.mvp_player_id)||state.adminPlayers.find(p=>p.id===match.mvp_player_id)||match.mvp):null;
    const mvpPerformance=mvpPlayer?playerPerformances.get(mvpPlayer.id):null;
    const mvpGoals=mvpPerformance?.goals.length||0;
    const mvpAssists=mvpPerformance?.assists.length||0;
    const mvpPoints=formatMatchPoints(pointsFor({rawPoints:(mvpPerformance?.rawPoints||0)+state.scoringSettings.mvp_points}));
    const mvpPerformanceSummary=[
      mvpGoals?`${mvpGoals} but${mvpGoals===1?"":"s"}`:"",
      mvpAssists?`${mvpAssists} passe${mvpAssists===1?"":"s"} décisive${mvpAssists===1?"":"s"}`:"",
      `${mvpPoints} pts`
    ].filter(Boolean).join(" · ");
    const headerTeams=$(".site-header .brand small");
    if(headerTeams)headerTeams.innerHTML=`${esc(teamName(match.home_team_id))} <i>vs</i> ${esc(teamName(match.away_team_id))}`;
    $("#match-detail").innerHTML=`<article class="match-summary-page"><section class="match-result-hero"><div class="match-result-status"><span class="status-pill final-status">RÉSULTAT FINAL</span><span class="match-result-date">${footballIcon("calendar-days")} ${dateLabel(match.played_at)}</span></div><div class="winner-banner ${winnerId?`winner ${teamIdentityClass(winnerId)}`:""}" ${winnerId?`style="${teamIdentityStyle(winnerId)}"`:""}>${winnerId?`${footballIcon("trophy")} Vainqueur : ${esc(teamName(match.home_team_id))}`:`${footballIcon("handshake")} Match nul`}</div><div class="match-detail-scoreboard"><div class="summary-team home-team ${teamIdentityClass(match.home_team_id)} ${winnerId===match.home_team_id?"winner-team":""}" style="${teamIdentityStyle(match.home_team_id)}">${teamBadgeMarkup(match.home_team_id,"team-badge-xl")}<strong>${esc(teamName(match.home_team_id))}</strong></div><div class="match-detail-score"><strong>${home}<i>–</i>${away}</strong><small>${esc(teamName(match.home_team_id))} vs ${esc(teamName(match.away_team_id))}</small></div><div class="summary-team away-team ${teamIdentityClass(match.away_team_id)} ${winnerId===match.away_team_id?"winner-team":""}" style="${teamIdentityStyle(match.away_team_id)}">${teamBadgeMarkup(match.away_team_id,"team-badge-xl")}<strong>${esc(teamName(match.away_team_id))}</strong></div></div></section><section class="player-of-match-card">${mvpPlayer?.name?`${playerAvatarMarkup(mvpPlayer,"player-avatar-mvp")}<div class="player-of-match-copy ${teamIdentityClass(mvpPlayer.team_id)}" style="${teamIdentityStyle(mvpPlayer.team_id)}"><span>${footballIcon("trophy")} Homme du match</span><button class="inline-profile-link" data-player="${esc(match.mvp_player_id)}">${playerNameWithMonthlyAwards(match.mvp_player_id)}</button><small>${teamBadgeMarkup(mvpPlayer.team_id,"team-badge-small")} ${esc(teamName(mvpPlayer.team_id))}</small><small class="mvp-match-points">${mvpPerformanceSummary}</small></div><strong class="potm-quote">Une performance exceptionnelle<br>qui a fait la différence !</strong>`:`<div class="potm-empty">${footballIcon("trophy")}<div><strong>Aucun Homme du match officiel</strong><small>Le titre n’a pas été attribué pour ce match.</small></div></div>`}</section><section class="match-detail-events"><div class="panel-heading"><div><span class="eyebrow">RÉSULTATS DU TERRAIN</span><h3>Faits de match</h3></div><span class="event-count">${goals.length} buts · ${assists.length} passes</span></div>${playerRows.length?playerRows.join(""):'<div class="empty-state">Aucun joueur n’a atteint 6,5 points.</div>'}</section><nav class="match-summary-actions">${previousMatch?`<button class="btn btn-outline" data-match="${esc(previousMatch.id)}">${footballIcon("arrow-left")} Voir le match précédent</button>`:'<button class="btn btn-outline" disabled>&#x2190; Aucun match précédent</button>'}<button class="btn btn-primary" data-go="home">${footballIcon("house")} Retour à l'accueil</button></nav></article>`;
    const winnerBanner=$("#match-detail .winner-banner");
    if(winnerId&&winnerBanner)winnerBanner.innerHTML=`${footballIcon("trophy")} Vainqueur : ${esc(teamName(winnerId))}`;
    const mvpCard=$("#match-detail .player-of-match-card");
    if(!mvpPlayer?.name)mvpCard.remove();
    if(!playerRows.length)$("#match-detail .match-detail-events").remove();
    showView("match-detail");
    if(!state.user)window.setTimeout(offerInstallAfterMatch,700);
    $("#match-detail .event-count")?.remove();
    document.title=`${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)} | Football Pisale`;
    $('meta[name="description"]').content=`${dateLabel(match.played_at)} : ${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)}. ${outcome}.`;
    if(pushHistory)setPublicRoute("match",id);
  }
  function showPublicLoadError(route){
    const destinations={
      match:{container:"#match-detail",view:"match-detail",title:"Match indisponible | Football Pisale"},
      team:{container:"#team-detail",view:"team-detail",title:"Équipe indisponible | Football Pisale"},
      player:{container:"#player-detail",view:"player-detail",title:"Joueur indisponible | Football Pisale"},
      month:{container:"#month-summary-content",view:"month-summary",title:"Résumé indisponible | Football Pisale"}
    };
    const destination=destinations[route];
    if(!destination)return;
    $(destination.container).innerHTML='<article class="public-detail-card"><span class="eyebrow">CONNEXION INDISPONIBLE</span><h2>Impossible de charger ces informations</h2><p>Vérifiez votre connexion Internet puis rechargez cette page.</p></article>';
    showView(destination.view);
    document.title=destination.title;
  }
  function showPublicLoadPending(route){
    const destinations={
      match:{container:"#match-detail",view:"match-detail",title:"Chargement du match | Football Pisale"},
      team:{container:"#team-detail",view:"team-detail",title:"Chargement de l'équipe | Football Pisale"},
      player:{container:"#player-detail",view:"player-detail",title:"Chargement du joueur | Football Pisale"},
      month:{container:"#month-summary-content",view:"month-summary",title:"Chargement du résumé | Football Pisale"}
    };
    const destination=destinations[route];
    if(!destination)return;
    $(destination.container).innerHTML='<article class="public-detail-card" role="status"><span class="eyebrow">FOOTBALL PISALE</span><h2>Chargement de la fiche…</h2><p>Un instant, nous récupérons les informations demandées.</p></article>';
    showView(destination.view);
    document.title=destination.title;
  }
  function openTeam(id,pushHistory=true){
    const team=state.teams.find(item=>item.id===id);if(!team)return;
    const roster=state.players.filter(player=>player.active&&player.team_id===id);
    const matches=state.matches.filter(match=>match.home_team_id===id||match.away_team_id===id);
    const record=teamRecord(id);
    const stats=aggregate().filter(player=>state.players.find(item=>item.id===player.id)?.team_id===id);
    const matchRows=matches.map(match=>matchMarkup(match)).join("");
    $("#team-detail").innerHTML=`<article class="team-profile-card ${teamIdentityClass(id)}" style="${teamIdentityStyle(id)}"><header class="team-profile-hero">${teamBadgeMarkup(id,"team-badge-xl")}<div><span class="eyebrow">ÉQUIPE</span><h1>${esc(team.name)}</h1><p>${esc(team.short_name||"Football Pisale")}</p></div></header><div class="team-profile-stats ${teamIdentityClass(id)}" style="${teamIdentityStyle(id)}"><article><strong>${roster.length}</strong><span>Joueurs actifs</span></article><article><strong>${record.matches}</strong><span>Matchs joués</span></article><article><strong>${record.wins}</strong><span>Victoires</span></article><article><strong>${record.draws}</strong><span>Nuls</span></article><article><strong>${record.losses}</strong><span>Défaites</span></article><article><strong>${record.goalsFor}</strong><span>Buts marqués</span></article><article><strong>${record.goalsAgainst}</strong><span>Buts encaissés</span></article></div><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">L'EFFECTIF</span><h2>Joueurs</h2></div></div><div class="players-grid">${roster.length?roster.map(player=>{const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0};return `<button class="player-card public-player-card ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}" data-player="${esc(player.id)}">${playerAvatarMarkup(player)}<span class="player-card-copy"><strong>${playerNameWithMonthlyAwards(player.id)}</strong><small>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(team.name)}${playerPositionLabel(player)?` · ${esc(playerPositionLabel(player))}`:""}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""}</small></span><span class="player-card-goals"><strong>${performance.goals}</strong><small>BUTS</small></span><span class="player-card-record">${performance.assists} passe${performance.assists===1?"":"s"}</span></button>`;}).join(""):'<div class="empty-state">Aucun joueur actif dans cette équipe.</div>'}</div></section><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">RÉSULTATS</span><h2>Matchs de l'équipe</h2></div></div><div class="public-match-grid">${matchRows||'<div class="empty-state">Aucun match publié.</div>'}</div></section></article>`;
    showView("team-detail");
    document.title=`${team.name} | Football Pisale`;
    $('meta[name="description"]').content=`Effectif, résultats et statistiques de ${team.name} sur Football Pisale.`;
    if(pushHistory)setPublicRoute("team",id);
  }
  function openPlayer(id,pushHistory=true){
    const player=state.players.find(item=>item.id===id);if(!player)return;
    const performance=aggregate().find(item=>item.id===id)||{goals:0,assists:0,mvp:0};
    const appearances=playerMatchStats(id);
    const matchRows=appearances.map(({match,goals,assists,points,isMvp})=>{
      const [home,away]=scoreFor(match);
      return `<article class="player-match-row"><span>${dateLabel(match.played_at)}</span><strong>${esc(teamName(match.home_team_id))} ${home}–${away} ${esc(teamName(match.away_team_id))}</strong><small>${goals} buts · ${assists} passes · ${points} pts${isMvp?" · Homme du match":""}</small><a class="text-btn" href="?match=${encodeURIComponent(match.id)}" data-match="${esc(match.id)}">Voir →</a></article>`;
    }).join("");
    $("#player-detail").innerHTML=`<article class="player-profile-card ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><header class="player-profile-hero">${playerAvatarMarkup(player,"player-avatar-xl")}<div><span class="eyebrow">PROFIL JOUEUR</span><h1>${playerNameWithMonthlyAwards(player.id)}</h1><a class="player-team-link" href="?team=${encodeURIComponent(player.team_id)}" data-team="${esc(player.team_id)}">${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}</a>${playerPositionLabel(player)?`<span class="player-position">${esc(playerPositionLabel(player))}</span>`:""}${player.number!==null&&player.number!==undefined?`<span class="player-number">N° ${player.number}</span>`:""}</div></header><div class="team-profile-stats player-profile-stats ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><article><strong>${appearances.length}</strong><span>Matchs répertoriés</span></article><article><strong>${performance.goals}</strong><span>Buts</span></article><article><strong>${performance.assists}</strong><span>Passes décisives</span></article><article><strong>${pointsFor(performance)}</strong><span>Points</span></article><article><strong>${performance.mvp}</strong><span>Homme du match</span></article></div>${performance.mvp?`<div class="player-honors">${footballIcon("trophy")} Homme du match · ${performance.mvp} fois</div>`:""}<section class="profile-section"><div class="section-heading"><div><span class="eyebrow">PARCOURS</span><h2>Historique des matchs</h2></div></div><div class="player-match-history">${matchRows||'<div class="empty-state">Aucune statistique publiée pour ce joueur.</div>'}</div><p class="table-note">Le nombre de matchs joués tient compte des présences sélectionnées. Les buts et les passes sont calculés depuis les événements enregistrés.</p></section></article>`;
    showView("player-detail");
    document.title=`${player.name} | Football Pisale`;
    $('meta[name="description"]').content=`Statistiques et matchs publiés de ${player.name}, ${teamName(player.team_id)}.`;
    if(pushHistory)setPublicRoute("player",id);
  }
  async function refreshUser(){
    if(!supabase)return;
    const {data:{session},error:sessionError}=await supabase.auth.getSession();
    if(sessionError){
      console.error("Unable to read Supabase session",sessionError);
      toast("Impossible de vérifier la session Supabase.");
      state.user=null;
      state.role=null;
      updateAdminUI();
      return;
    }
    state.user=session?.user||null; state.role=null;
    if(state.user){
      const {data,error}=await supabase
        .from("admin_users")
        .select("role,approved")
        .eq("user_id",state.user.id)
        .maybeSingle();
      if(error){
        console.error("Unable to read administrator role",error);
        await supabase.auth.signOut();
        state.user=null;
        toast("Impossible de vérifier les droits administrateur.");
        updateAdminUI();
        return;
      }
      if(data?.approved) state.role=data.role;
    }
    if(state.user&&!state.role){
      await supabase.auth.signOut();
      state.user=null;
      toast("Ce compte n'a pas accès à l'administration.");
    }
    updateAdminUI();
  }
  const adminPageTitles={dashboard:"Tableau de bord",teams:"Équipes",players:"Joueurs",history:"Historique des matchs",record:"Enregistrer un match",notifications:"Notifications",access:"Gestion des accès"};
  function setAdminLayout(enabled){
    $("#admin-app").classList.toggle("hidden",!enabled);
    $(".site-header").classList.toggle("hidden",enabled);
    $(".container").classList.toggle("hidden",enabled);
    $(".site-footer").classList.toggle("hidden",enabled);
    document.body.classList.toggle("public-site",!enabled);
  }
  function showAdminPage(name,updateHistory=true){
    if(!state.user||!state.role)return;
    if(!adminPageTitles[name]||(name==="access"&&state.role!=="owner"))name="dashboard";
    setAdminLayout(true);
    $$(".admin-page").forEach(page=>page.classList.toggle("hidden",page.id!==`admin-page-${name}`));
    $$("[data-admin-page]").forEach(button=>button.classList.toggle("active",button.dataset.adminPage===name));
    $("#admin-page-title").textContent=adminPageTitles[name];
    if(name==="teams")showTeamDirectory();
    if(name==="notifications")loadNotificationAdmin();
    $("#admin-sidebar").classList.remove("open");
    $("#admin-sidebar-backdrop").classList.add("hidden");
    if(updateHistory){
      const url=new URL(location.href);
      ["match","team","player","month"].forEach(param=>url.searchParams.delete(param));
      url.searchParams.set("admin",name);
      history.pushState({adminPage:name},"",url);
    }
    if(name==="history"){showAdminHistoryDirectory();renderAdminMatchHistory();}
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function showAdminShell(){
    $("#admin-modal").classList.add("hidden");
    $("#admin-topbar-email").textContent=state.user?.email||"";
    $("#admin-sidebar-email").textContent=state.user?.email||"";
    const url=new URL(location.href);
    if(!url.searchParams.has("admin")&&["match","team","player"].some(param=>url.searchParams.has(param))){
      setAdminLayout(false);
      return;
    }
    const requested=url.searchParams.get("admin")||"dashboard";
    const page=!adminPageTitles[requested]||(requested==="access"&&state.role!=="owner")?"dashboard":requested;
    showAdminPage(page,false);
    if(url.searchParams.get("admin")!==page||["match","team","player","month"].some(param=>url.searchParams.has(param))){
      ["match","team","player","month"].forEach(param=>url.searchParams.delete(param));
      url.searchParams.set("admin",page);
      history.replaceState({adminPage:url.searchParams.get("admin")},"",url);
    }
  }
  function showPublicSite(){
    setAdminLayout(false);
    $("#admin-sidebar").classList.remove("open");
    $("#admin-sidebar-backdrop").classList.add("hidden");
    const url=new URL(location.href);
    url.searchParams.delete("admin");
    history.pushState({},"",url);
    showView("home");
    if(sessionStorage.getItem("fp-viewed-match")==="true")window.setTimeout(offerInstallAfterMatch,300);
  }
  async function loadNotificationAdmin(){
    if(!supabase||!state.user||!state.role)return;
    const [subscriptions,campaigns,deliveries]=await Promise.all([
      supabase.from("push_subscriptions").select("id,enabled"),
      supabase.from("notification_campaigns").select("id,campaign_key,notification_type,status,attempted_at,sent_at,created_at").order("created_at",{ascending:false}).limit(100),
      supabase.from("notification_deliveries").select("campaign_id,status")
    ]);
    if(subscriptions.error||campaigns.error||deliveries.error){
      msg($("#notification-admin-message"),"La migration des notifications doit être appliquée pour afficher l'administration.","error");
      return;
    }
    const totalRows=subscriptions.data||[],campaignRows=campaigns.data||[],deliveryRows=deliveries.data||[];
    $("#notification-total").textContent=String(totalRows.length);
    $("#notification-active").textContent=String(totalRows.filter(row=>row.enabled).length);
    $("#notification-campaign-count").textContent=String(campaignRows.length);
    const counts=new Map();
    deliveryRows.forEach(row=>{
      const current=counts.get(row.campaign_id)||{total:0,sent:0,failed:0,expired:0};
      current.total++;
      if(row.status==="sent")current.sent++;
      if(row.status==="failed")current.failed++;
      if(row.status==="expired")current.expired++;
      counts.set(row.campaign_id,current);
    });
    const labels={match_published:"Nouveau match",player_created:"Nouveau joueur",monthly_summary:"Résumé mensuel"};
    $("#notification-history").innerHTML=campaignRows.length?campaignRows.map(campaign=>{
      const count=counts.get(campaign.id)||{total:0,sent:0,failed:0,expired:0};
      const date=campaign.sent_at||campaign.attempted_at||campaign.created_at;
      return `<tr><td>${esc(labels[campaign.notification_type]||campaign.notification_type)}</td><td>${dateLabel(String(date).slice(0,10))}</td><td>${esc(campaign.status)}</td><td>${count.sent} envoyées · ${count.failed} échecs · ${count.expired} expirées</td></tr>`;
    }).join(""):'<tr><td colspan="4" class="empty-state">Aucune campagne enregistrée.</td></tr>';
  }
  function updateAdminUI(){
    $("#auth-panel").classList.toggle("hidden",!!state.user);
    $$(".owner-only").forEach(x=>x.classList.toggle("hidden",state.role!=="owner"));
    if(state.user&&state.role){
      showAdminShell();
      return;
    }
    setAdminLayout(false);
    if(!state.user){
      state.adminPlayers=[];
      state.adminMatches=[];
      state.adminEvents=[];
      state.adminParticipants=[];
      state.selectedMatchParticipantIds=[];
      state.currentMatch=null;
      state.currentTeamId=null;
      state.currentPlayerId=null;
      state.playerFormTeamId=null;
      state.playerFormReturnTeamId=null;
      state.playerFormReturnProfileId=null;
      ["admin-stat-matches","admin-stat-teams","admin-stat-players","admin-stat-goals"].forEach(id=>$("#"+id).textContent="—");
      ["admin-recent-matches","admin-top-performers","admin-activity-list","admin-draft-list","admin-team-directory","admin-player-stats","admin-player-list","admin-match-history-list","access-requests","admin-user-list","current-events","admin-history-detail","admin-team-profile","admin-player-profile"].forEach(id=>$("#"+id).innerHTML="");
      $("#admin-player-result-count").textContent="";
      showTeamDirectory();
      $("#admin-team-search").value="";
      $("#admin-team-result-count").textContent="";
      showPlayerDirectory();
      $("#admin-history-detail").classList.add("hidden");
      $("#admin-history-directory").classList.remove("hidden");
      $("#mvp-player").innerHTML='<option value="">Aucun joueur sélectionné</option>';
      $("#mvp-suggestion").textContent="";
      ["team-form","player-admin-form"].forEach(id=>$("#"+id).reset());
      $("#player-admin-form select[name=team_id]").disabled=false;
      resetMatchForm();
      $("#team-form").classList.add("hidden");
      closePlayerModal();
      $("#admin-topbar-email").textContent="";
      $("#admin-sidebar-email").textContent="";
      const url=new URL(location.href);
      if(url.searchParams.has("admin")){
        url.searchParams.delete("admin");
        history.replaceState({},"",url);
      }
    }
  }
  function adminMatchScore(match){const [home,away]=scoreFor(match,state.adminEvents);return `${home} – ${away}`;}
  function matchRecordMarkup(match,actionLabel="Détails",action="data-view-match"){
    const status=match.status==="published"?"Publié":"Brouillon";
    return `<div class="admin-record"><span><strong class="admin-record-teams"><span class="history-team-name ${teamIdentityClass(match.home_team_id)}">${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))}</span> <small>vs</small> <span class="history-team-name ${teamIdentityClass(match.away_team_id)}">${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</span></strong><small>${dateLabel(match.played_at)} · ${match.venue?esc(match.venue)+" · ":""}${match.adminStatus||status}</small></span><strong class="admin-record-score">${adminMatchScore(match)}</strong><button class="btn btn-outline btn-small" ${action}="${esc(match.id)}">${actionLabel}</button></div>`;
  }
  async function renderAdminData(){
    const publishedMatches=state.adminMatches.filter(match=>match.status==="published");
    const goals=state.adminEvents.filter(event=>event.event_type==="goal"&&publishedMatches.some(match=>match.id===event.match_id)).length;
    $("#admin-stat-matches").textContent=publishedMatches.length;
    $("#admin-stat-teams").textContent=state.teams.length;
    $("#admin-stat-players").textContent=state.adminPlayers.filter(player=>player.active).length;
    $("#admin-stat-goals").textContent=goals;
    if(supabase){
      const now=Date.now(),seven=new Date(now-7*24*60*60*1000).toISOString(),thirty=new Date(now-30*24*60*60*1000).toISOString();
      const installationCount=(since=null)=>{
        let query=supabase.from("app_installations").select("id",{count:"exact",head:true});
        if(since)query=query.gte("confirmed_at",since);
        return query;
      };
      const [total,week,month]=await Promise.all([
        installationCount(),installationCount(seven),installationCount(thirty)
      ]);
      if(!total.error&&!week.error&&!month.error){
        $("#admin-stat-install-total").textContent=total.count??"—";
        $("#admin-stat-install-7d").textContent=week.count??"—";
        $("#admin-stat-install-30d").textContent=month.count??"—";
      }else{
        console.error("Unable to load installation analytics",total.error||week.error||month.error);
        $("#admin-stat-install-total").textContent="—";
        $("#admin-stat-install-7d").textContent="—";
        $("#admin-stat-install-30d").textContent="—";
      }
    }
    const recent=state.adminMatches.slice(0,5);
    $("#admin-recent-matches").innerHTML=recent.length?recent.map(match=>matchRecordMarkup(match,"Détails")).join(""):'<div class="empty-state">Aucun match enregistré pour le moment.</div>';
    $("#admin-activity-list").innerHTML=recent.length?recent.map(match=>{
      const row={...match,adminStatus:match.status==="published"?"Résultat publié":"Brouillon en cours"};
      return `<div class="admin-record"><span><strong>${esc(teamName(match.home_team_id))} vs ${esc(teamName(match.away_team_id))}</strong><small>${row.adminStatus} · ${dateLabel(match.played_at)}</small></span><span class="activity-dot ${match.status==="published"?"published":""}"></span></div>`;
    }).join(""):'<div class="empty-state">Aucune activité enregistrée.</div>';
    const rankings=aggregate().sort((a,b)=>b.goals-a.goals||b.assists-a.assists||b.mvp-a.mvp||a.name.localeCompare(b.name,"fr")),maxGoals=Math.max(1,...rankings.map(player=>player.goals));
    $("#admin-top-performers").innerHTML=rankings.length?rankings.slice(0,5).map((player,index)=>{const teamId=state.adminPlayers.find(item=>item.id===player.id)?.team_id;return `<div class="admin-chart-row ${teamIdentityClass(teamId)}" style="${teamIdentityStyle(teamId)}"><span class="admin-chart-rank">${index+1}</span><span class="admin-chart-name">${playerNameWithMonthlyAwards(player.id)}<small>${teamBadgeMarkup(teamId,"team-badge-small")} ${esc(player.team)}</small><i style="width:${Math.max(4,Math.round(player.goals/maxGoals*100))}%"></i></span><strong>${player.goals}</strong></div>`;}).join(""):'<div class="empty-state">Aucune statistique publiée pour le moment.</div>';
    const draftMatches=state.adminMatches.filter(match=>match.status==="draft");
    $("#admin-draft-list").innerHTML=draftMatches.length?draftMatches.map(match=>matchRecordMarkup(match,"Reprendre","data-edit-match")).join(""):'<div class="empty-state">Aucun brouillon à reprendre.</div>';
    renderAdminTeams();
    renderAdminPlayers();
    renderAdminMatchHistory();
    populateAdminSelects();
    if(state.role==="owner")await loadAccessRequests();
  }
  function populateAdminSelects(){
    const options=state.teams.map(team=>`<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("");
    const homeSelect=$('#match-form select[name="home_team"]'),awaySelect=$('#match-form select[name="away_team"]');
    const homeValue=homeSelect.value,awayValue=awaySelect.value;
    homeSelect.innerHTML=options;awaySelect.innerHTML=options;
    homeSelect.value=state.teams.some(team=>team.id===homeValue)?homeValue:(state.teams[0]?.id||"");
    awaySelect.value=state.teams.some(team=>team.id===awayValue)?awayValue:(state.teams[1]?.id||state.teams[0]?.id||"");
    awaySelect.querySelectorAll("option").forEach(option=>{option.disabled=option.value===homeSelect.value;});
    if(awaySelect.value===homeSelect.value)awaySelect.value=state.teams.find(team=>team.id!==homeSelect.value)?.id||"";
    renderSelectedTeamBadge(homeSelect,"home");
    renderSelectedTeamBadge(awaySelect,"away");
    setSelectOptions($('#player-admin-form select[name="team_id"]'),'<option value="">Choisir une équipe</option>'+options);
    setSelectOptions($("#admin-player-team-filter"),'<option value="">Toutes les équipes</option>'+options);
    setSelectOptions($("#admin-match-team-filter"),'<option value="">Toutes les équipes</option>'+options);
    renderMatchParticipants();
    renderWizardScoreboard();
  }
  function setSelectOptions(select,options){
    const previous=select.value;
    select.innerHTML=options;
    if([...select.options].some(option=>option.value===previous))select.value=previous;
  }
  function renderSelectedTeamBadge(select,side){
    const host=$(`[data-team-select-badge="${side}"]`);
    if(host)host.innerHTML=select.value?teamBadgeMarkup(select.value,"team-badge-small"):"";
    if(select){
      applyTeamIdentity(select.parentElement,select.value);
      applyTeamIdentity(select,select.value);
    }
  }
  function showTeamDirectory(){
    $("#admin-team-directory-header").classList.remove("hidden");
    $("#admin-team-directory-list").classList.remove("hidden");
    $("#admin-team-profile").classList.add("hidden");
  }
  function showTeamProfile(){
    $("#admin-team-directory-header").classList.add("hidden");
    $("#admin-team-directory-list").classList.add("hidden");
    $("#admin-team-profile").classList.remove("hidden");
  }
  function showPlayerDirectory(){
    $("#admin-player-page-header").classList.remove("hidden");
    $("#admin-player-directory").classList.remove("hidden");
    $("#admin-player-profile").classList.add("hidden");
  }
  function showPlayerProfile(){
    $("#admin-player-page-header").classList.add("hidden");
    $("#admin-player-directory").classList.add("hidden");
    $("#admin-player-profile").classList.remove("hidden");
  }
  function renderAdminTeams(){
    const search=$("#admin-team-search").value.trim().toLocaleLowerCase("fr");
    const teams=state.teams.filter(team=>!search||`${team.name} ${team.short_name||""}`.toLocaleLowerCase("fr").includes(search));
    $("#admin-team-result-count").textContent=`${teams.length} équipe${teams.length===1?"":"s"}`;
    $("#admin-team-directory").innerHTML=teams.length?teams.map(team=>{
      const roster=state.adminPlayers.filter(player=>player.team_id===team.id);
      const record=teamRecord(team.id,state.adminMatches,state.adminEvents);
      return `<article class="team-directory-card ${teamIdentityClass(team.id)}" style="${teamIdentityStyle(team.id)}"><div class="team-directory-card-heading">${teamBadgeMarkup(team.id,"team-badge-xl")}<div><h2>${esc(team.name)}</h2><p>${team.short_name?`<span class="team-abbreviation">${esc(team.short_name)}</span>`:"Équipe"}</p></div></div><div class="team-directory-card-stats"><span>${footballIcon("users-round")}<strong>${roster.length}</strong><small>Joueurs</small></span><span>${footballIcon("calendar-days")}<strong>${record.matches}</strong><small>Matchs</small></span><span>${footballIcon("trophy")}<strong>${record.wins}</strong><small>Victoires</small></span><span>${footballIcon("arrow-left-right")}<strong>${record.draws}</strong><small>Nuls</small></span><span>${footballIcon("circle-x")}<strong>${record.losses}</strong><small>Défaites</small></span></div><div class="team-directory-card-actions"><button class="btn btn-outline btn-small" data-open-team="${esc(team.id)}">${footballIcon("eye")} Voir l'équipe</button><button class="btn btn-team-edit btn-small" data-edit-team="${esc(team.id)}">${footballIcon("pencil")} Modifier</button></div></article>`;
    }).join(""):`<div class="empty-state">${state.teams.length?"Aucune équipe ne correspond à cette recherche.":"Aucune équipe enregistrée."}</div>`;
    if(state.currentTeamId&&$("#admin-team-profile")&&!$("#admin-team-profile").classList.contains("hidden"))renderTeamProfile(state.currentTeamId);
  }
  function renderTeamProfile(id){
    const team=state.teams.find(item=>item.id===id);if(!team)return;
    state.currentTeamId=id;
    const profile=$("#admin-team-profile");
    applyTeamIdentity(profile,id);
    const roster=state.adminPlayers.filter(player=>player.team_id===id);
    const publishedMatches=state.adminMatches.filter(match=>match.status==="published"&&(match.home_team_id===id||match.away_team_id===id)).sort((a,b)=>b.played_at.localeCompare(a.played_at));
    const record=teamRecord(id,state.adminMatches,state.adminEvents);
    const stats=[
      {label:"Matchs joués",value:record.matches,icon:"calendar-days",tone:"navy"},
      {label:"Victoires",value:record.wins,icon:"trophy",tone:"green"},
      {label:"Défaites",value:record.losses,icon:"circle-x",tone:"red"},
      {label:"Nuls",value:record.draws,icon:"arrow-left-right",tone:"gold"},
      {label:"Buts marqués",value:record.goalsFor,icon:"goal",tone:"green"},
      {label:"Buts encaissés",value:record.goalsAgainst,icon:"shield",tone:"navy"}
    ];
    const description=typeof team.description==="string"?team.description.trim():"";
    const infoRows=[team.short_name?`<div><dt>Abréviation</dt><dd>${esc(team.short_name)}</dd></div>`:"",description?`<div><dt>À propos</dt><dd>${esc(description)}</dd></div>`:""].filter(Boolean).join("");
    const players=[...roster].sort((a,b)=>Number(b.active)-Number(a.active)||a.name.localeCompare(b.name)).slice(0,4);
    const playerCards=players.map(player=>`<button class="team-player-card ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}" data-open-player="${esc(player.id)}">${playerAvatarMarkup(player,"team-player-avatar")}<strong>${playerNameWithMonthlyAwards(player.id)}</strong>${playerPositionLabel(player)?`<span>${esc(playerPositionLabel(player))}</span>`:""}${player.number!==null&&player.number!==undefined?`<small>#${esc(player.number)}</small>`:""}</button>`).join("");
    const matchCards=publishedMatches.slice(0,4).map(match=>{
      const [home,away]=scoreFor(match,state.adminEvents);
      const isHome=match.home_team_id===id;
      const teamScore=isHome?home:away,opponentScore=isHome?away:home;
      const result=teamScore===opponentScore?"draw":teamScore>opponentScore?"win":"loss";
      const resultLabel=result==="draw"?"Nul":result==="win"?"Victoire":"Défaite";
      const playedAt=match.played_at?new Date(`${match.played_at}T12:00:00`):null;
      const validDate=playedAt&&!Number.isNaN(playedAt.getTime());
      const homeTeam=state.teams.find(item=>item.id===match.home_team_id);
      const awayTeam=state.teams.find(item=>item.id===match.away_team_id);
      return `<button class="team-recent-match-card" data-view-match="${esc(match.id)}"><time class="team-recent-match-date"${validDate?` datetime="${esc(match.played_at)}"`:""}><strong>${validDate?playedAt.toLocaleDateString("fr-FR",{day:"2-digit"}):"—"}</strong><span>${validDate?playedAt.toLocaleDateString("fr-FR",{month:"short"}):""}</span></time><span class="team-recent-match-team">${teamBadgeMarkup(homeTeam?.id,"team-badge-small")}<strong>${esc(homeTeam?.name||"Équipe")}</strong></span><strong class="team-recent-match-score">${home} – ${away}</strong><span class="team-recent-match-team">${teamBadgeMarkup(awayTeam?.id,"team-badge-small")}<strong>${esc(awayTeam?.name||"Équipe")}</strong></span><span class="team-match-result ${result}">${resultLabel}</span></button>`;
    }).join("");
    profile.innerHTML=`<button class="btn btn-outline btn-small team-profile-back" data-back-team-list>${footballIcon("arrow-left")} Retour aux équipes</button><header class="admin-team-profile-hero ${teamIdentityClass(id)}" style="${teamIdentityStyle(id)}"><div class="admin-team-profile-identity">${teamBadgeMarkup(id,"team-badge-xl")}<div><span class="eyebrow">FICHE ÉQUIPE</span><h2>${esc(team.name)}</h2>${team.short_name?`<span class="team-abbreviation">${esc(team.short_name)}</span>`:""}${description?`<p>${esc(description)}</p>`:""}</div></div><div class="admin-team-profile-watermark" aria-hidden="true">${teamBadgeMarkup(id,"team-badge-watermark")}</div><div class="admin-team-profile-actions"><button class="btn btn-primary btn-small" data-add-player-to-team="${esc(team.id)}">${footballIcon("plus")} Ajouter un joueur</button><button class="btn btn-team-edit btn-small" data-edit-team="${esc(team.id)}">${footballIcon("pencil")} Modifier</button></div></header><section class="team-overview-stats ${teamIdentityClass(id)}" style="${teamIdentityStyle(id)}" aria-label="Statistiques de l'équipe">${stats.map(stat=>`<article class="team-overview-stat ${stat.tone}">${footballIcon(stat.icon)}<strong>${stat.value}</strong><span>${esc(stat.label)}</span></article>`).join("")}</section><div class="admin-team-profile-grid"><section class="admin-card team-roster-section"><div class="team-profile-section-heading"><div>${footballIcon("users-round")}<div><span class="eyebrow">LES JOUEURS</span><h3>Effectif de l'équipe</h3></div></div><button class="text-btn" data-team-players="${esc(team.id)}">Voir tous les joueurs ${footballIcon("arrow-right")}</button></div>${playerCards?`<div class="team-player-grid">${playerCards}</div>`:'<div class="empty-state">Aucun joueur enregistré pour cette équipe.</div>'}</section><section class="admin-card team-matches-section"><div class="team-profile-section-heading"><div>${footballIcon("calendar-days")}<div><span class="eyebrow">RÉSULTATS</span><h3>Matchs récents</h3></div></div><button class="text-btn" data-team-history="${esc(team.id)}">Voir tous les matchs ${footballIcon("arrow-right")}</button></div>${matchCards?`<div class="team-recent-match-list">${matchCards}</div>`:'<div class="empty-state">Aucun match publié pour cette équipe.</div>'}</section></div>${infoRows?`<section class="admin-card team-information-section"><div class="team-profile-section-heading"><div>${footballIcon("shield")}<div><span class="eyebrow">IDENTITÉ</span><h3>Informations de l'équipe</h3></div></div></div><dl>${infoRows}</dl></section>`:""}`;
    showTeamProfile();
  }
  function renderAdminPlayers(){
    const search=$("#admin-player-search").value.trim().toLocaleLowerCase("fr");
    const teamFilter=$("#admin-player-team-filter").value;
    const statusFilter=$("#admin-player-status-filter").value;
    const players=state.adminPlayers.filter(player=>(!search||player.name.toLocaleLowerCase("fr").includes(search))&&(!teamFilter||player.team_id===teamFilter)&&(!statusFilter||(statusFilter==="active")===!!player.active));
    const summaries=[
      {label:"Joueurs enregistrés",value:state.adminPlayers.length,icon:"users-round"},
      ...state.teams.map(team=>({label:team.name,value:state.adminPlayers.filter(player=>player.team_id===team.id).length,icon:"shield"})),
      {label:"Joueurs actifs",value:state.adminPlayers.filter(player=>player.active).length,icon:"activity"}
    ];
    $("#admin-player-stats").innerHTML=summaries.map(item=>`<article class="admin-stat-card"><span class="admin-stat-icon">${footballIcon(item.icon)}</span><div><span>${esc(item.label)}</span><strong>${item.value}</strong></div></article>`).join("");
    const performanceById=new Map(aggregate().map(player=>[player.id,player]));
    $("#admin-player-list").innerHTML=players.length?players.map(player=>{
      const performance=performanceById.get(player.id)||{goals:0,assists:0,mvp:0};
      const appearances=playerMatchStats(player.id,state.adminMatches.filter(match=>match.status==="published"),state.adminEvents,state.adminParticipants).length;
      return `<article class="player-directory-card ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><div class="player-directory-card-head">${playerAvatarMarkup(player,"player-avatar-directory")}<div class="player-directory-card-identity"><strong>${playerNameWithMonthlyAwards(player.id)}</strong><span>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}</span></div><span class="status-pill ${player.active?"published":"draft"}">${player.active?"Actif":"Inactif"}</span></div><div class="player-directory-card-meta">${playerPositionLabel(player)?`<span>${esc(playerPositionLabel(player))}</span>`:""}${player.number!==null&&player.number!==undefined?`<span>N° ${esc(player.number)}</span>`:""}</div><div class="player-directory-card-stats"><span><strong>${appearances}</strong><small>Matchs</small></span><span><strong>${performance.goals}</strong><small>Buts</small></span><span><strong>${performance.assists}</strong><small>Passes</small></span><span><strong>${performance.mvp}</strong><small>Homme du match</small></span></div><div class="player-directory-card-actions"><button class="btn btn-outline btn-small" data-open-player="${esc(player.id)}">${footballIcon("eye")} Voir profil</button><button class="btn btn-primary btn-small" data-edit-player="${esc(player.id)}">${footballIcon("pencil")} Modifier</button></div></article>`;
    }).join(""):'<div class="admin-card player-directory-empty"><div class="empty-state">${state.adminPlayers.length?"Aucun joueur ne correspond à ces filtres.":"Aucun joueur enregistré pour le moment."}</div></div>';
    $("#admin-player-result-count").textContent=`${players.length} joueur${players.length===1?"":"s"} affiché${players.length===1?"":"s"} sur ${state.adminPlayers.length}`;
  }
  function renderPlayerProfile(id){
    const player=state.adminPlayers.find(item=>item.id===id);if(!player)return;
    if(state.currentPlayerId!==id)state.playerHistoryExpanded=false;
    state.currentPlayerId=id;
    const publishedMatches=state.adminMatches.filter(match=>match.status==="published");
    const appearances=playerMatchStats(id,publishedMatches,state.adminEvents,state.adminParticipants);
    const goals=state.events.filter(event=>event.player_id===id&&event.event_type==="goal"&&event.goal_type!=="own_goal").length;
    const assists=state.events.filter(event=>event.player_id===id&&event.event_type==="assist").length;
    const awards=publishedMatches.filter(match=>match.mvp_player_id===id).length;
    const team=state.teams.find(item=>item.id===player.team_id);
    const recentAppearances=state.playerHistoryExpanded?appearances:appearances.slice(0,5);
    const recentRows=recentAppearances.map(({match,goals:playerGoals,assists:playerAssists,isMvp})=>{
      const [home,away]=scoreFor(match,state.adminEvents);
      return `<button class="player-performance-row" data-view-match="${esc(match.id)}"><span class="player-performance-teams">${teamBadgeMarkup(match.home_team_id,"team-badge-small")}<strong>${esc(teamName(match.home_team_id))}</strong><span>vs</span>${teamBadgeMarkup(match.away_team_id,"team-badge-small")}<strong>${esc(teamName(match.away_team_id))}</strong></span><strong class="player-performance-score">${home}–${away}</strong><span>${dateLabel(match.played_at)}</span><span>${playerGoals} but${playerGoals===1?"":"s"}</span><span>${playerAssists} passe${playerAssists===1?"":"s"}</span><span class="player-performance-award ${isMvp?"earned":""}">${isMvp?"Homme du match":"—"}</span></button>`;
    }).join("");
    const profile=$("#admin-player-profile");
    profile.innerHTML=`<div class="player-profile-page ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><button class="btn btn-outline btn-small player-profile-back" data-back-player-list><span class="football-icon" aria-hidden="true">&#x2190;</span> Retour aux joueurs</button><section class="player-profile-banner ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><div class="player-profile-banner-identity">${playerAvatarMarkup(player,"player-avatar-profile")}<div class="player-profile-name-block"><div class="player-profile-name-row"><h2>${playerNameWithMonthlyAwards(player.id)}</h2><span class="status-pill ${player.active?"published":"draft"}">${player.active?"Actif":"Inactif"}</span></div><button class="player-profile-team" data-open-team="${esc(player.team_id)}">${teamBadgeMarkup(player.team_id,"team-badge-small")}<strong>${esc(team?.name||"Équipe")}</strong></button><div class="player-profile-tags">${playerPositionLabel(player)?`<span>${esc(playerPositionLabel(player))}</span>`:""}${player.number!==null&&player.number!==undefined?`<span>${footballIcon("hash")} N° ${esc(player.number)}</span>`:""}</div></div></div><div class="player-profile-team-watermark" aria-hidden="true">${teamBadgeMarkup(player.team_id,"team-badge-watermark")}</div><button class="btn btn-outline btn-small player-profile-edit" data-edit-player="${esc(player.id)}">${footballIcon("pencil")} Modifier</button></section><div class="player-profile-stat-grid ${teamIdentityClass(player.team_id)}" style="${teamIdentityStyle(player.team_id)}"><article class="player-profile-stat-card">${footballIcon("activity")}<div><strong>${appearances.length}</strong><span>Matchs joués*</span></div></article><article class="player-profile-stat-card">${footballIcon("goal")}<div><strong>${goals}</strong><span>Buts</span></div></article><article class="player-profile-stat-card">${footballIcon("target")}<div><strong>${assists}</strong><span>Passes décisives</span></div></article><article class="player-profile-stat-card">${footballIcon("trophy")}<div><strong>${awards}</strong><span>Homme du match</span></div></article></div><div class="player-profile-content-grid"><section class="admin-card player-recent-card"><div class="player-profile-section-heading">${footballIcon("chart-no-axes-column-increasing")}<h3>Performance récente</h3></div><div class="player-performance-table"><div class="player-performance-row player-performance-head"><span>Match</span><span>Score</span><span>Date</span><span>Buts</span><span>Passes</span><span>Homme du match</span></div>${recentRows||'<div class="empty-state">Aucun match publié associé à ce joueur.</div>'}</div>${appearances.length>5?`<button class="text-btn player-history-toggle" data-toggle-player-history="${esc(player.id)}">${state.playerHistoryExpanded?"Afficher les matchs récents":"Voir tout l'historique"} <span class="football-icon" aria-hidden="true">&#x2192;</span></button>`:""}<p class="table-note">* Le nombre de matchs tient compte des présences sélectionnées; les buts, passes et points restent calculés depuis les événements.</p></section><div class="player-profile-aside"><section class="admin-card player-about-card"><div class="player-profile-section-heading">${footballIcon("users-round")}<h3>À propos du joueur</h3></div><dl><div><dt>Équipe actuelle</dt><dd><button class="player-about-team" data-open-team="${esc(player.team_id)}">${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(team?.name||"Équipe")}</button></dd></div><div><dt>Poste</dt><dd>${playerPositionLabel(player)||"Non renseigné"}</dd></div><div><dt>Numéro</dt><dd>${player.number!==null&&player.number!==undefined?`N° ${player.number}`:"Non renseigné"}</dd></div><div><dt>Statut</dt><dd><span class="status-pill ${player.active?"published":"draft"}">${player.active?"Actif":"Inactif"}</span></dd></div></dl></section><section class="admin-card player-awards-card"><div class="player-profile-section-heading">${footballIcon("award")}<h3>Récompenses</h3></div>${awards?`<div class="player-award-item">${footballIcon("trophy")}<strong>${awards} fois Homme du match</strong></div>`:'<p class="player-no-awards">Aucune récompense enregistrée.</p>'}</section></div></div></div>`;
    showPlayerProfile();
  }
  function renderAdminMatchHistory(){
    if(!$("#admin-match-history-list"))return;
    const team=$("#admin-match-team-filter").value,status=$("#admin-match-status-filter").value;
    const from=$("#admin-match-date-from").value,to=$("#admin-match-date-to").value;
    const matches=state.adminMatches.filter(match=>(!team||match.home_team_id===team||match.away_team_id===team)&&(!status||match.status===status)&&(!from||match.played_at>=from)&&(!to||match.played_at<=to));
    $("#admin-match-history-list").innerHTML=matches.length?matches.map(match=>`<tr><td>${dateLabel(match.played_at)}</td><td><strong><span class="history-team-name ${teamIdentityClass(match.home_team_id)}">${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))}</span> vs <span class="history-team-name ${teamIdentityClass(match.away_team_id)}">${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</span></strong><small class="table-subline">${match.venue?esc(match.venue):"Match amical"}</small></td><td><strong>${adminMatchScore(match)}</strong></td><td><span class="status-pill ${match.status==="published"?"published":"draft"}">${match.status==="published"?"Publié":"Brouillon"}</span></td><td><button class="text-btn" data-view-match="${esc(match.id)}">Ouvrir la fiche</button></td></tr>`).join(""):'<tr><td colspan="5"><div class="empty-state">Aucun match pour ces filtres.</div></td></tr>';
  }
  function renderHistoryDetail(id){
    const match=state.adminMatches.find(item=>item.id===id);if(!match)return;
    showAdminPage("history");
    const events=matchEvents(id,state.adminEvents);
    const [home,away]=scoreFor(match,state.adminEvents);
    const detail=$("#admin-history-detail");
    const visibleEvents=events.filter(event=>event.event_type==="goal"||!event.related_goal_id);
    detail.dataset.matchId=id;
    const shareUrl=matchUrl(id);
    const whatsappUrl=`https://wa.me/?text=${encodeURIComponent(`${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)} · ${shareUrl}`)}`;
    const eventCountLabels={yellow_card:"carton jaune",red_card:"carton rouge",clean_sheet:"clean sheet"};
    const eventCountPluralLabels={yellow_card:"cartons jaunes",red_card:"cartons rouges",clean_sheet:"clean sheets"};
    const eventCounts=[
      `${events.filter(event=>event.event_type==="goal").length} buts`,
      `${events.filter(event=>event.event_type==="assist").length} passes`,
      ...["yellow_card","red_card","clean_sheet"].map(type=>{
        const count=events.filter(event=>event.event_type===type).length;
        return count?`${count} ${count===1?eventCountLabels[type]:eventCountPluralLabels[type]}`:"";
      }).filter(Boolean)
    ].join(" · ");
    detail.innerHTML=`<button class="btn btn-outline btn-small match-detail-back" data-close-history-detail>${footballIcon("arrow-left")} Retour à l'historique</button><header class="match-admin-detail-header"><div><span class="eyebrow">${match.status==="published"?"MATCH PUBLIÉ":"BROUILLON"}</span><h2><span class="history-team-name ${teamIdentityClass(match.home_team_id)}">${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))}</span><strong class="match-admin-detail-score">${home}<i aria-hidden="true">–</i>${away}</strong><span class="history-team-name ${teamIdentityClass(match.away_team_id)}">${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</span></h2><p>${dateLabel(match.played_at)}${match.venue?" · "+esc(match.venue):" · Match amical"}</p></div><div class="match-admin-detail-actions">${match.status==="draft"?`<button class="btn btn-primary" data-edit-match="${esc(match.id)}">${footballIcon("pencil")} Modifier le brouillon</button>`:`<button class="btn btn-primary" data-reopen-match="${esc(match.id)}">${footballIcon("pencil")} Modifier</button>`}<button class="btn btn-danger" data-delete-match="${esc(match.id)}">${footballIcon("trash-2")} Supprimer le match</button></div></header>${match.summary?`<p class="match-admin-summary">${esc(match.summary)}</p>`:""}${match.mvp?.name?`<p class="detail-mvp">${footballIcon("trophy")} Homme du match : ${esc(match.mvp.name)}</p>`:""}<section class="match-share-card"><div class="match-view-count"><span class="match-view-icon">${footballIcon("users-round")}</span><div><strong id="match-view-count">—</strong><span>Personnes ayant ouvert ce lien</span></div></div><div class="match-share-actions"><a class="btn btn-whatsapp" href="${esc(whatsappUrl)}" target="_blank" rel="noopener noreferrer">${footballIcon("message-circle")} WhatsApp</a><button class="btn btn-outline" type="button" data-copy-match="${esc(id)}">${footballIcon("copy")} Copier le lien</button><button class="btn btn-outline" type="button" data-copy-match-status="${esc(id)}">${footballIcon("copy")} Lien pour statut</button></div><p id="match-share-status" class="form-message" role="status"></p></section><section class="match-admin-detail-section"><div class="match-admin-section-heading"><div><span class="eyebrow">RÉSULTATS DU TERRAIN</span><h3>Faits du match</h3></div><span>${eventCounts}</span></div>${visibleEvents.length?visibleEvents.map(event=>{const assist=event.event_type==="goal"?assistsForGoal(event,events):null;const teamId=state.adminPlayers.find(player=>player.id===event.player_id)?.team_id;const label=event.event_type==="goal"?`But · ${esc(goalTypeLabel(event.goal_type))}`:event.event_type==="assist"?"Passe décisive":esc(matchEventLabels[event.event_type]||"Événement");const icon=event.event_type==="goal"?"goal":event.event_type==="assist"?"target":"shield";return `<div class="admin-record ${teamIdentityClass(teamId)}" style="${teamIdentityStyle(teamId)}"><span><strong class="admin-event-title">${footballIcon(icon)} ${label}</strong><small>${teamBadgeMarkup(teamId,"team-badge-small")} ${esc(playerName(event.player_id))} · ${esc(teamName(teamId))}${assist?" · Passe : "+esc(playerName(assist.player_id)):""}</small></span></div>`;}).join(""):'<div class="empty-state">Aucun événement enregistré.</div>'}</section>`;
    $("#admin-history-header").classList.add("hidden");
    $("#admin-history-toolbar").classList.add("hidden");
    $("#admin-history-directory").classList.add("hidden");
    detail.classList.remove("hidden");
    $("#admin-page-title").textContent="Fiche du match";
    loadMatchViewCount(id);
  }
  function showAdminHistoryDirectory(){
    $("#admin-history-header").classList.remove("hidden");
    $("#admin-history-toolbar").classList.remove("hidden");
    $("#admin-history-directory").classList.remove("hidden");
    $("#admin-history-detail").classList.add("hidden");
  }
  async function loadAccessRequests(){
    if(state.role!=="owner")return;
    const scoringForm=$("#scoring-settings-form");
    Object.keys(defaultScoringSettings).forEach(key=>{scoringForm.elements[key].value=state.scoringSettings[key];});
    const [requests,admins]=await Promise.all([
      supabase.from("access_requests").select("*").eq("status","pending").order("created_at"),
      supabase.rpc("get_admin_accounts")
    ]);
    $("#access-requests").innerHTML=requests.error?'<p class="empty-state">Impossible de charger les demandes.</p>':(requests.data||[]).map(request=>`<div class="admin-record"><span><strong>${esc(request.email)}</strong><small>Demande du ${new Date(request.created_at).toLocaleDateString("fr-FR")}</small></span><button class="btn btn-primary btn-small" data-approve="${esc(request.id)}" data-email="${esc(request.email)}">Approuver</button></div>`).join("")||'<div class="empty-state">Aucune demande en attente.</div>';
    $("#admin-user-list").innerHTML=admins.error?'<p class="empty-state">Impossible de charger les administrateurs.</p>':(admins.data||[]).map(admin=>{
      const isOwner=admin.role==="owner";
      const isCurrent=admin.user_id===state.user.id;
      const status=admin.approved?'status-pill published':'status-pill draft';
      const statusText=admin.approved?'Actif':'Suspendu';
      const actions=isOwner||isCurrent
        ?isCurrent?' <span class="status-pill published">Compte actuel</span>':''
        :`<span class="admin-user-actions"><button class="btn btn-outline btn-small" data-set-admin-status="${esc(admin.user_id)}" data-approved="${admin.approved?"false":"true"}">${admin.approved?"Suspendre":"Réactiver"}</button><button class="danger-btn" data-delete-admin="${esc(admin.user_id)}">Supprimer</button></span>`;
      return `<div class="admin-record"><span><strong>${esc(admin.email||"E-mail indisponible")}</strong><small>${isOwner?"Propriétaire":"Administrateur"} · ${esc(admin.user_id)}</small></span><span class="${status}">${statusText}</span>${actions}</div>`;
    }).join("")||'<div class="empty-state">Aucun administrateur autorisé.</div>';
  }
  async function saveScoringSettings(event){
    event.preventDefault();
    if(state.role!=="owner"){msg($("#scoring-settings-message"),"Seul le propriétaire peut modifier le barème.","error");return;}
    const form=$("#scoring-settings-form");
    if(!form.reportValidity())return;
    const payload={};
    for(const key of Object.keys(defaultScoringSettings)){
      payload[key]=Number(form.elements[key].value);
      if(!Number.isFinite(payload[key])){
        msg($("#scoring-settings-message"),"Tous les points doivent être des nombres valides.","error");
        return;
      }
    }
    const button=form.querySelector('button[type="submit"]');
    button.disabled=true;
    msg($("#scoring-settings-message"),"Enregistrement…");
    try{
      const {data,error}=await supabase.from("scoring_settings").update(payload).eq("id",true).select("*").single();
      if(error){console.error("Unable to save scoring settings",error);msg($("#scoring-settings-message"),friendlyDbError(error),"error");return;}
      state.scoringSettings={...defaultScoringSettings};
      Object.keys(defaultScoringSettings).forEach(key=>{state.scoringSettings[key]=Number(data[key]);});
      renderPublic();
      await renderAdminData();
      msg($("#scoring-settings-message"),"Barème enregistré et appliqué aux statistiques.","success");
      toast("Barème mis à jour.");
    }catch(error){
      console.error("Unexpected error while saving scoring settings",error);
      msg($("#scoring-settings-message"),"Impossible d'enregistrer le barème. Réessayez.","error");
    }finally{
      button.disabled=false;
    }
  }
  async function inviteAdmin(event){
    event.preventDefault();
    if(state.role!=="owner"){msg($("#admin-invite-message"),"Seul le propriétaire peut inviter un administrateur.","error");return;}
    const form=$("#admin-invite-form");
    if(!form.reportValidity())return;
    const button=form.querySelector('button[type="submit"]'),email=form.elements.email.value.trim().toLowerCase();
    button.disabled=true;
    msg($("#admin-invite-message"),"Envoi de l'invitation…");
    try{
      const {data,error}=await supabase.functions.invoke("invite-admin",{body:{email}});
      if(error){
        console.error("Unable to send administrator invitation",error);
        let errorMessage=error.message||"Impossible d'envoyer l'invitation.";
        const response=error.context;
        if(response&&typeof response.json==="function"){
          const responseBody=await response.json().catch(()=>null);
          if(typeof responseBody?.error==="string")errorMessage=responseBody.error;
        }
        msg($("#admin-invite-message"),errorMessage,"error");
        return;
      }
      if(!data?.success){
        msg($("#admin-invite-message"),data?.error||"La fonction d'invitation n'a pas confirmé l'envoi.","error");
        return;
      }
      form.reset();
      msg($("#admin-invite-message"),data.warning||`Invitation envoyée à ${email}.`,"success");
      await loadAccessRequests();
    }catch(error){
      console.error("Unexpected error while sending administrator invitation",error);
      msg($("#admin-invite-message"),"Impossible d'envoyer l'invitation. Vérifiez la connexion et la fonction Edge.","error");
    }finally{
      button.disabled=false;
    }
  }
  async function openAdminMatch(id,changePage=true){
    const match=state.adminMatches.find(item=>item.id===id);if(!match)return;
    if(changePage)showAdminPage("record");
    state.currentMatch=match;
    const matchForm=$("#match-form");
    matchForm.elements.id.value=match.id;
    matchForm.elements.played_at.value=match.played_at||"";
    matchForm.elements.home_team.value=match.home_team_id;
    matchForm.elements.away_team.value=match.away_team_id;
    matchForm.elements.venue.value=match.venue||"";
    matchForm.elements.summary.value=match.summary||"";
    state.selectedMatchParticipantIds=state.adminParticipants.filter(participant=>participant.match_id===match.id).map(participant=>participant.player_id);
    renderMatchParticipants();
    $("#match-form-title").textContent="Modifier le brouillon";
    const [actualHome,actualAway]=scoreFor(match,state.adminEvents);
    $("#score-home").value=match.expected_home_score??actualHome;
    $("#score-away").value=match.expected_away_score??actualAway;
    $("#publish-success").classList.add("hidden");
    $("#wizard-next").classList.remove("hidden");
    $("#publish-match").classList.add("hidden");
    $("#save-match-draft").classList.remove("hidden");
    $("#mvp-player").value=match.mvp_player_id||"";
    setWizardStep(match.expected_home_score==null?2:1);
    renderWizardScoreboard();
    renderGoalForms();
    renderGoalSummary();
    renderAdditionalEventOptions();
    renderPotm();
    renderMatchReview();
    msg($("#match-message"),"");
    msg($("#publish-message"),"");
  }
  function setWizardStep(step){
    state.wizardStep=Math.max(1,Math.min(5,step));
    const published=state.currentMatch?.status==="published";
    $$(".match-wizard-step").forEach((section,index)=>section.classList.toggle("hidden",index+1!==state.wizardStep));
    $$("[data-wizard-goto]").forEach(button=>{
      const current=Number(button.dataset.wizardGoto);
      button.classList.toggle("active",current===state.wizardStep);
      button.classList.toggle("complete",current<state.wizardStep);
      button.setAttribute("aria-current",current===state.wizardStep?"step":"false");
      button.disabled=published;
    });
    $("#wizard-back").disabled=state.wizardStep===1||published;
    $("#wizard-next").classList.toggle("hidden",state.wizardStep===5||published);
    $("#publish-match").classList.toggle("hidden",state.wizardStep!==5||published);
    $("#save-match-draft").classList.toggle("hidden",published);
    renderWizardScoreboard();
    if(state.wizardStep===3){renderGoalForms();renderGoalSummary();}
    if(state.wizardStep===4)renderPotm();
    if(state.wizardStep===5)renderMatchReview();
  }
  function renderWizardScoreboard(){
    const form=$("#match-form");
    const homeId=form.elements.home_team.value,awayId=form.elements.away_team.value;
    const home=state.teams.find(team=>team.id===homeId),away=state.teams.find(team=>team.id===awayId);
    const homeName=home?.name||form.elements.home_team.selectedOptions[0]?.textContent.trim()||"Première équipe";
    const awayName=away?.name||form.elements.away_team.selectedOptions[0]?.textContent.trim()||"Deuxième équipe";
    const score=wizardScore();
    $("#wizard-home-name").textContent=homeName;
    $("#wizard-away-name").textContent=awayName;
    applyTeamIdentity($("#wizard-home-name").parentElement,homeId);
    applyTeamIdentity($("#wizard-away-name").parentElement,awayId);
    $("#wizard-home-badge").innerHTML=homeId?teamBadgeMarkup(homeId,"team-badge-large"):"";
    $("#wizard-away-badge").innerHTML=awayId?teamBadgeMarkup(awayId,"team-badge-large"):"";
    renderSelectedTeamBadge(form.elements.home_team,"home");
    renderSelectedTeamBadge(form.elements.away_team,"away");
    $("#score-home-label").textContent=homeName;
    $("#score-away-label").textContent=awayName;
    $("#wizard-score").textContent=score.every(Number.isFinite)?`${score[0]} : ${score[1]}`:"— : —";
    const result=!score.every(Number.isInteger)?"Score à compléter":score[0]===score[1]?"Match nul":score[0]>score[1]?`${homeName} gagne`:`${awayName} gagne`;
    $("#wizard-result").textContent=state.currentMatch?.status==="published"?"Publié":result;
    $("#score-result").textContent=result;
  }
  function renderMatchParticipants(){
    const form=$("#match-form"),container=$("#match-participant-selector");
    if(!form||!container)return;
    const teamIds=[form.elements.home_team.value,form.elements.away_team.value].filter(Boolean);
    state.selectedMatchParticipantIds=state.selectedMatchParticipantIds.filter(playerId=>{
      const player=state.adminPlayers.find(item=>item.id===playerId);
      return player&&teamIds.includes(player.team_id);
    });
    const selected=new Set(state.selectedMatchParticipantIds);
    container.innerHTML=teamIds.map(teamId=>{
      const teamPlayers=state.adminPlayers.filter(player=>player.team_id===teamId);
      const team=state.teams.find(item=>item.id===teamId);
      return `<section class="match-participant-team ${teamIdentityClass(teamId)}" style="${teamIdentityStyle(teamId)}"><header class="match-participant-team-header"><span class="match-participant-team-name">${teamBadgeMarkup(teamId,"team-badge-small")}<strong>${esc(team?.name||"Équipe")}</strong><small data-participant-count>${teamPlayers.filter(player=>selected.has(player.id)).length} sélectionné(s)</small></span><label class="match-participant-select-all"><input type="checkbox" data-select-all-team="${esc(teamId)}"> <span>Sélectionner toute l'équipe</span></label></header>${teamPlayers.length?`<div class="match-participant-list">${teamPlayers.map(player=>`<label class="match-participant-option"><input type="checkbox" data-match-player data-player-team="${esc(teamId)}" value="${esc(player.id)}" ${selected.has(player.id)?"checked":""}><span>${esc(player.name)}${player.active?"":" <small>(inactif)</small>"}</span></label>`).join("")}</div>`:'<p class="empty-state match-participant-empty">Aucun joueur enregistré dans cette équipe.</p>'}</section>`;
    }).join("")||'<p class="empty-state">Choisissez les deux équipes pour afficher leurs joueurs.</p>';
    syncMatchParticipantControls();
  }
  function syncMatchParticipantControls(){
    const container=$("#match-participant-selector");
    if(!container)return;
    const selectedInputs=$$("[data-match-player]:checked",container);
    state.selectedMatchParticipantIds=selectedInputs.map(input=>input.value);
    const selected=new Set(state.selectedMatchParticipantIds);
    container.querySelectorAll("[data-select-all-team]").forEach(control=>{
      const teamPlayers=$$("[data-match-player]",container).filter(input=>input.dataset.playerTeam===control.dataset.selectAllTeam);
      const selectedCount=teamPlayers.filter(input=>selected.has(input.value)).length;
      control.checked=teamPlayers.length>0&&selectedCount===teamPlayers.length;
      control.indeterminate=selectedCount>0&&selectedCount<teamPlayers.length;
      const count=control.closest(".match-participant-team-header").querySelector("[data-participant-count]");
      if(count)count.textContent=`${selectedCount} sélectionné(s)`;
    });
  }
  function renderGoalForms(){
    const match=state.currentMatch;
    if(!match){$("#goal-entry-list").innerHTML='<p class="empty-state">Enregistrez les informations du match avant les buts.</p>';return;}
    const [homeCount,awayCount]=wizardScore(),teams=[
      {id:match.home_team_id,name:teamName(match.home_team_id),count:homeCount},
      {id:match.away_team_id,name:teamName(match.away_team_id),count:awayCount}
    ];
    const goals=matchGoalEvents(match.id);
    const cards=[];
    teams.forEach(team=>{
      const players=new Map(state.adminPlayers.map(player=>[player.id,player]));
      const teamGoals=goals.filter(goal=>goalCreditedTeamId(goal,match,players)===team.id);
      for(let index=0;index<team.count;index++){
        const goal=teamGoals[index],assist=goal?assistsForGoal(goal):null;
        const opponentTeamId=team.id===match.home_team_id?match.away_team_id:match.home_team_id;
        const scorerTeamId=goal?.goal_type==="own_goal"?opponentTeamId:team.id;
        const eligible=state.adminPlayers.filter(player=>player.team_id===scorerTeamId);
        const playerOptions=eligible.map(player=>`<option value="${esc(player.id)}" ${player.id===goal?.player_id?"selected":""}>${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
        const assistOptions=eligible.filter(player=>player.id!==goal?.player_id).map(player=>`<option value="${esc(player.id)}" ${player.id===assist?.player_id?"selected":""}>${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
        cards.push(`<article class="goal-entry-card ${teamIdentityClass(team.id)}" style="${teamIdentityStyle(team.id)}" data-goal-entry data-team-id="${esc(team.id)}" data-goal-id="${esc(goal?.id||"")}"><div class="goal-entry-heading">${teamBadgeMarkup(team.id,"team-badge-small")}<div><strong>But ${index+1} · ${esc(team.name)}</strong><small>${goal?"Modifier l'événement":"Nouvel événement"}</small></div></div><div class="goal-entry-fields"><label data-scorer-label>${goal?.goal_type==="own_goal"?"Joueur à l'origine du but contre son camp":"Buteur"}<select data-goal-scorer required><option value="">Choisir un joueur</option>${playerOptions}</select></label><label>Type de but<select data-goal-type>${goalTypes.map(([value,label])=>`<option value="${value}" ${(goal?.goal_type||"open_play")===value?"selected":""}>${label}</option>`).join("")}</select></label><label class="goal-assist-toggle ${goal?.goal_type==="own_goal"?"hidden":""}"><input data-goal-assisted type="checkbox" ${assist?"checked":""} ${goal?.goal_type==="own_goal"?"disabled":""}> Passe décisive</label><label data-assist-field class="${assist?"":"hidden"}">Joueur ayant fait la passe<select data-goal-assist><option value="">Choisir un joueur</option>${assistOptions}</select></label></div></article>`);
      }
    });
    $("#goal-count-label").textContent=`${goals.length} / ${homeCount+awayCount} buts enregistrés`;
    $("#goal-entry-list").innerHTML=cards.join("")||'<p class="empty-state">Aucun but à détailler. Vous pouvez continuer vers le choix de l’Homme du match.</p>';
    $("#goal-entry-list").querySelectorAll("[data-goal-entry]").forEach(card=>{
      card.querySelector("[data-goal-scorer]").addEventListener("change",()=>refreshAssistOptions(card));
      card.querySelector("[data-goal-type]").addEventListener("change",()=>refreshGoalScorerOptions(card));
      card.querySelector("[data-goal-assisted]").addEventListener("change",event=>{
        card.querySelector("[data-assist-field]").classList.toggle("hidden",!event.currentTarget.checked);
        refreshAssistOptions(card);
      });
      refreshGoalScorerOptions(card);
    });
  }
  function refreshGoalScorerOptions(card){
    const match=state.currentMatch;if(!match)return;
    const ownGoal=card.querySelector("[data-goal-type]").value==="own_goal";
    const creditedTeamId=card.dataset.teamId;
    const scorerTeamId=ownGoal?(creditedTeamId===match.home_team_id?match.away_team_id:match.home_team_id):creditedTeamId;
    const scorerSelect=card.querySelector("[data-goal-scorer]"),previous=scorerSelect.value;
    scorerSelect.innerHTML='<option value="">Choisir un joueur</option>'+state.adminPlayers.filter(player=>player.team_id===scorerTeamId).map(player=>`<option value="${esc(player.id)}">${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
    if([...scorerSelect.options].some(option=>option.value===previous))scorerSelect.value=previous;
    card.querySelector("[data-scorer-label]").firstChild.textContent=ownGoal?"Joueur à l'origine du but contre son camp":"Buteur";
    const assistToggle=card.querySelector("[data-goal-assisted]");
    const assistField=card.querySelector("[data-assist-field]");
    if(ownGoal){
      assistToggle.checked=false;
      assistToggle.disabled=true;
      assistField.classList.add("hidden");
      card.querySelector(".goal-assist-toggle").classList.add("hidden");
    }else{
      assistToggle.disabled=false;
      card.querySelector(".goal-assist-toggle").classList.remove("hidden");
      assistField.classList.toggle("hidden",!assistToggle.checked);
    }
    refreshAssistOptions(card);
  }
  function refreshAssistOptions(card){
    const scorerId=card.querySelector("[data-goal-scorer]").value,scorerTeamId=state.adminPlayers.find(player=>player.id===scorerId)?.team_id,assistSelect=card.querySelector("[data-goal-assist]"),previous=assistSelect.value;
    assistSelect.innerHTML='<option value="">Choisir un joueur</option>'+state.adminPlayers.filter(player=>player.team_id===scorerTeamId&&player.id!==scorerId).map(player=>`<option value="${esc(player.id)}">${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
    if([...assistSelect.options].some(option=>option.value===previous))assistSelect.value=previous;
  }
  function renderAdditionalEventOptions(){
    const select=$("#extra-event-player"),match=state.currentMatch;
    if(!select)return;
    const previous=select.value;
    if(!match){select.innerHTML='<option value="">Choisir un joueur</option>';return;}
    const eventType=$("#extra-event-type").value;
    let eligibleTeams=[match.home_team_id,match.away_team_id];
    if(eventType==="clean_sheet"){
      const homeScore=match.expected_home_score??Number($("#score-home").value);
      const awayScore=match.expected_away_score??Number($("#score-away").value);
      eligibleTeams=[];
      if(awayScore===0)eligibleTeams.push(match.home_team_id);
      if(homeScore===0)eligibleTeams.push(match.away_team_id);
    }
    let players=state.adminPlayers.filter(player=>eligibleTeams.includes(player.team_id));
    if(state.selectedMatchParticipantIds.length){
      const participants=new Set(state.selectedMatchParticipantIds);
      players=players.filter(player=>participants.has(player.id));
    }
    select.innerHTML='<option value="">Choisir un joueur</option>'+players.map(player=>`<option value="${esc(player.id)}">${esc(player.name)} · ${esc(teamName(player.team_id))}${player.active?"":" (inactif)"}</option>`).join("");
    if(players.some(player=>player.id===previous))select.value=previous;
    if(eventType==="clean_sheet"&&!eligibleTeams.length){
      msg($("#extra-event-message"),"Aucun clean sheet possible : les deux équipes ont encaissé au moins un but.","error");
    }else if(!players.length){
      msg($("#extra-event-message"),"Aucun joueur éligible. Vérifiez les joueurs présents et les équipes du match.","error");
    }else msg($("#extra-event-message"),"");
  }
  async function addMatchExtraEvent(){
    const match=state.currentMatch;
    if(!match||match.status!=="draft"){msg($("#extra-event-message"),"Ouvrez un brouillon pour ajouter un événement.","error");return;}
    const eventType=$("#extra-event-type").value,playerId=$("#extra-event-player").value;
    const player=state.adminPlayers.find(item=>item.id===playerId);
    if(!player){msg($("#extra-event-message"),"Choisissez un joueur participant au match.","error");return;}
    if(eventType==="clean_sheet"){
      const homeScore=match.expected_home_score,awayScore=match.expected_away_score;
      const conceded=player.team_id===match.home_team_id?awayScore:player.team_id===match.away_team_id?homeScore:null;
      if(conceded!==0){msg($("#extra-event-message"),"Un clean sheet ne peut être attribué qu'à une équipe qui n'a concédé aucun but.","error");return;}
      if(matchEvents(match.id,state.adminEvents).some(item=>item.event_type==="clean_sheet"&&item.player_id===playerId)){
        msg($("#extra-event-message"),"Ce joueur a déjà un clean sheet enregistré pour ce match.","error");return;
      }
    }else if(![match.home_team_id,match.away_team_id].includes(player.team_id)){
      msg($("#extra-event-message"),"Le joueur doit appartenir à l'une des deux équipes du match.","error");return;
    }
    const button=$("#add-match-extra-event");
    button.disabled=true;
    try{
      const {data,error}=await supabase.from("match_events").insert({match_id:match.id,player_id:playerId,event_type:eventType}).select("*").single();
      if(error){msg($("#extra-event-message"),friendlyDbError(error),"error");return;}
      state.adminEvents.push(data);
      renderAdditionalEventOptions();
      renderGoalSummary();
      renderPotm();
      renderMatchReview();
      msg($("#extra-event-message"),`${matchEventLabels[eventType]} ajouté pour ${player.name}.`,"success");
    }catch(error){
      console.error("Unable to add match event",error);
      msg($("#extra-event-message"),"Impossible d'ajouter cet événement. Réessayez.","error");
    }finally{
      button.disabled=false;
    }
  }
  function renderGoalSummary(){
    const match=state.currentMatch;
    if(!match){$("#current-events").innerHTML="";return;}
    const events=matchEvents(match.id,state.adminEvents),goals=events.filter(event=>event.event_type==="goal"),players=new Map(state.adminPlayers.map(player=>[player.id,player]));
    const rows=goals.map((goal,index)=>{
      const player=players.get(goal.player_id),assist=assistsForGoal(goal),creditedTeamId=goalCreditedTeamId(goal,match,players);
      const scorerLabel=goal.goal_type==="own_goal"?`${esc(player?.name||"Joueur")} (${esc(teamName(player?.team_id))})`:esc(player?.name||"Joueur");
      return `<div class="admin-record ${teamIdentityClass(creditedTeamId)}" style="${teamIdentityStyle(creditedTeamId)}"><span><strong>${esc(teamName(creditedTeamId))} · ${scorerLabel}</strong><small>${esc(goalTypeLabel(goal.goal_type))} · Passe : ${assist?esc(playerName(assist.player_id)):"Aucune"}</small></span><button type="button" class="danger-btn" data-delete-goal="${esc(goal.id)}" aria-label="Retirer le but ${index+1}">Retirer</button></div>`;
    });
    const legacy=events.filter(event=>event.event_type==="assist"&&!event.related_goal_id).map(event=>`<div class="admin-record"><span><strong class="admin-event-title">${footballIcon("target")} Passe décisive · ${esc(playerName(event.player_id))}</strong><small>Ancienne saisie non associée à un but</small></span><button type="button" class="danger-btn" data-delete-event="${esc(event.id)}">Retirer</button></div>`);
    const extra=events.filter(event=>matchEventLabels[event.event_type]).map(event=>{
      const player=state.adminPlayers.find(item=>item.id===event.player_id);
      return `<div class="admin-record"><span><strong>${esc(teamName(player?.team_id))} · ${esc(player?.name||"Joueur")}</strong><small>${esc(matchEventLabels[event.event_type])}</small></span><button type="button" class="danger-btn" data-delete-event="${esc(event.id)}">Retirer</button></div>`;
    });
    $("#current-events").innerHTML=[...rows,...legacy,...extra].join("")||'<p class="empty-state">Les détails enregistrés apparaîtront ici.</p>';
  }
  function renderPotm(){
    const match=state.currentMatch;if(!match)return;
    const events=matchEvents(match.id,state.adminEvents),performance=new Map();
    const select=$("#mvp-player"),selected=select.value||match.mvp_player_id||"";
    const formatPoints=value=>value.toFixed(1).replace(/\.0$/,"").replace(".",",");
    events.forEach(event=>{
      const stats=performance.get(event.player_id)||{goals:0,assists:0,otherEvents:0,rawPoints:0};
      stats.rawPoints+=pointsForEvent(event);
      if(event.event_type==="goal"&&event.goal_type!=="own_goal")stats.goals++;
      else if(event.event_type==="assist")stats.assists++;
      else stats.otherEvents++;
      performance.set(event.player_id,stats);
    });
    const attendedPlayers=new Set(state.selectedMatchParticipantIds);
    performance.forEach((stats,playerId)=>{
      if(attendedPlayers.has(playerId))stats.rawPoints+=state.scoringSettings.presence_points;
    });
    const ranking=[...performance].map(([playerId,stats])=>({...stats,playerId,score:pointsFor({rawPoints:stats.rawPoints}),teamId:state.adminPlayers.find(player=>player.id===playerId)?.team_id})).sort((a,b)=>b.score-a.score||playerName(a.playerId).localeCompare(playerName(b.playerId)));
    const high=ranking[0]?.score;
    $("#potm-ranking").innerHTML=ranking.length?ranking.map((entry,index)=>{
      const isSelected=entry.playerId===selected;
      const rawTotal=entry.rawPoints+(isSelected?state.scoringSettings.mvp_points:0);
      const displayedTotal=pointsFor({rawPoints:rawTotal});
      const breakdown=isSelected?`<small class="potm-points-breakdown">${attendedPlayers.has(entry.playerId)?`${formatPoints(state.scoringSettings.presence_points)} pts présence + `:""}${formatPoints(entry.rawPoints-(attendedPlayers.has(entry.playerId)?state.scoringSettings.presence_points:0))} pts événements + bonus de ${formatPoints(state.scoringSettings.mvp_points)} pts pour l'Homme du match${rawTotal>state.scoringSettings.max_points?` · plafonné à ${formatPoints(state.scoringSettings.max_points)} pts`:""}</small>`:"";
      return `<article class="potm-ranking-row ${entry.score===high?"recommended":""}"><span class="potm-rank">${index+1}</span><span class="player-avatar">${esc(initials(playerName(entry.playerId)))}</span><span class="potm-player-name"><strong>${esc(playerName(entry.playerId))}</strong><small>${esc(teamName(entry.teamId))} · ${entry.goals} buts · ${entry.assists} passes${entry.otherEvents?` · ${entry.otherEvents} autre(s) événement(s)`:""}</small></span><strong class="potm-points">${formatPoints(isSelected?displayedTotal:entry.score)} pts${breakdown}</strong>${entry.score===high?'<span class="status-pill published">Suggestion</span>':""}<button type="button" class="btn btn-outline btn-small" data-select-mvp="${esc(entry.playerId)}">${isSelected?"Sélectionné":"Choisir"}</button></article>`;
    }).join(""):'<p class="empty-state">Ajoutez un but, une passe, un carton ou un clean sheet pour suggérer un Homme du match.</p>';
    select.innerHTML='<option value="">Aucun joueur sélectionné</option>'+ranking.map(entry=>{
      const optionPoints=pointsFor({rawPoints:entry.rawPoints+(entry.playerId===selected?state.scoringSettings.mvp_points:0)});
      return `<option value="${esc(entry.playerId)}">${esc(playerName(entry.playerId))} · ${formatPoints(optionPoints)} pts</option>`;
    }).join("");
    if(selected&&ranking.some(entry=>entry.playerId===selected))select.value=selected;
    const recommended=ranking.filter(entry=>entry.score===high);
    $("#mvp-suggestion").textContent=high===undefined?"Le choix officiel de l'Homme du match reste facultatif.":`Recommandation${recommended.length>1?" (égalité)":""} : ${recommended.map(entry=>`${playerName(entry.playerId)} (${formatPoints(entry.score)} pts au total)`).join(" · ")}. Le bonus du titre est ajouté après votre choix.`;
  }
  function renderMatchReview(){
    const match=state.currentMatch;if(!match){$("#match-review").innerHTML="";return;}
    const [home,away]=scoreFor(match,state.adminEvents),goals=matchGoalEvents(match.id),events=matchEvents(match.id,state.adminEvents);
    const selected=$("#mvp-player").value||match.mvp_player_id||"";
    const formatPoints=value=>value.toFixed(1).replace(/\.0$/,"").replace(".",",");
    const players=new Map(state.adminPlayers.map(player=>[player.id,player]));
    const goalRows=goals.map(goal=>{
      const scorer=players.get(goal.player_id),creditedTeamId=goalCreditedTeamId(goal,match,players),assist=assistsForGoal(goal);
      const scorerName=goal.goal_type==="own_goal"?`${scorer?.name||"Joueur non défini"} (${teamName(scorer?.team_id)})`:scorer?.name||"Buteur non défini";
      return `<div class="match-review-row ${teamIdentityClass(creditedTeamId)}" style="${teamIdentityStyle(creditedTeamId)}"><span>${teamBadgeMarkup(creditedTeamId,"team-badge-small")} ${esc(teamName(creditedTeamId))}</span><strong>${esc(scorerName)}</strong><span>${esc(goalTypeLabel(goal.goal_type))}</span><span>${assist?esc(playerName(assist.player_id)):"Aucune passe"}</span></div>`;
    }).join("");
    const extraEvents=events.filter(event=>matchEventLabels[event.event_type]).map(event=>`<span>${esc(playerName(event.player_id))} · ${esc(matchEventLabels[event.event_type])}</span>`).join("");
    const selectedHasPresence=state.selectedMatchParticipantIds.includes(selected);
    const selectedRawPoints=selected?events.filter(event=>event.player_id===selected).reduce((total,event)=>total+pointsForEvent(event),0)+(selectedHasPresence?state.scoringSettings.presence_points:0):0;
    const rawTotal=selectedRawPoints+(selected?state.scoringSettings.mvp_points:0);
    const matchTotal=selected?pointsFor({rawPoints:rawTotal}):0;
    const pointsSummary=selected
      ?`Points estimés pour ce match : <strong>${formatPoints(matchTotal)} pts</strong> (${selectedHasPresence?`${formatPoints(state.scoringSettings.presence_points)} pts présence + `:""}${formatPoints(selectedRawPoints-(selectedHasPresence?state.scoringSettings.presence_points:0))} pts événements + bonus de ${formatPoints(state.scoringSettings.mvp_points)} pts pour l'Homme du match${rawTotal>state.scoringSettings.max_points?` · plafond de ${formatPoints(state.scoringSettings.max_points)} pts appliqué`:""}).`
      :"Aucun homme du match sélectionné : aucun bonus de titre n'est compté.";
    $("#match-review").innerHTML=`<div class="match-review-meta"><span>${dateLabel(match.played_at)}</span><span>${match.venue?esc(match.venue):"Lieu non renseigné"}</span></div><div class="match-review-score"><span>${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))}</span><strong>${home} – ${away}</strong><span>${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</span><b>${home===away?"Match nul":home>away?`${esc(teamName(match.home_team_id))} gagne`:`${esc(teamName(match.away_team_id))} gagne`}</b></div><h3>Buts et passes</h3><div class="match-review-table"><div class="match-review-row heading"><span>Équipe créditée</span><span>Joueur</span><span>Type</span><span>Passe</span></div>${goalRows||'<p class="empty-state">Aucun but enregistré.</p>'}</div>${extraEvents?`<h3>Cartons et clean sheets</h3><div class="match-review-extras">${extraEvents}</div>`:""}<p class="match-review-potential">Homme du match suggéré : ${esc($("#mvp-suggestion").textContent||"Aucune suggestion.")}</p><p class="match-review-confirmed">Choix officiel : <strong>${selected?esc(playerName(selected)):"Non désigné"}</strong></p><p class="match-review-points">${pointsSummary}</p><p class="form-hint muted small">${events.filter(event=>event.event_type==="assist"&&!event.related_goal_id).length?"Ce brouillon contient aussi des passes issues d'anciennes saisies non associées à un but. ":""}Les statistiques publiques ne sont mises à jour qu'après publication.</p>`;
  }
  function resetMatchForm(){
    const form=$("#match-form");
    form.reset();form.elements.id.value="";    $("#score-home").value="0";$("#score-away").value="0";
    state.selectedMatchParticipantIds=[];
    const today=new Date();
    form.elements.played_at.value=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if(state.teams[1])form.elements.away_team.value=state.teams[1].id;
    $("#match-form-title").textContent="Informations du match";
    msg($("#match-message"),"");
    $("#publish-success").classList.add("hidden");
    $("#view-published-match").dataset.match="";
    $("#published-match-link").value="";
    state.currentMatch=null;
    $("#goal-entry-list").innerHTML="";
    $("#current-events").innerHTML="";
    renderAdditionalEventOptions();
    $("#potm-ranking").innerHTML="";
    $("#match-review").innerHTML="";
    renderMatchParticipants();
    setWizardStep(1);
  }
  function showPublishSuccess(match){
    const url=matchUrl(match.id);
    const text=`${teamName(match.home_team_id)} ${scoreFor(match,state.adminEvents).join("–")} ${teamName(match.away_team_id)} · ${url}`;
    $("#published-match-link").value=url;
    $("#share-match-whatsapp").href=`https://wa.me/?text=${encodeURIComponent(text)}`;
    $("#view-published-match").dataset.match=match.id;
    $("#publish-success").classList.remove("hidden");
  }
  function removeDeletedMatchFromState(matchId,invalidatedMonth){
    state.matches=state.matches.filter(match=>match.id!==matchId);
    state.events=state.events.filter(event=>event.match_id!==matchId);
    state.participants=state.participants.filter(participant=>participant.match_id!==matchId);
    state.adminMatches=state.adminMatches.filter(match=>match.id!==matchId);
    state.adminEvents=state.adminEvents.filter(event=>event.match_id!==matchId);
    state.adminParticipants=state.adminParticipants.filter(participant=>participant.match_id!==matchId);
    if(invalidatedMonth)state.monthlyAwardSelections.delete(invalidatedMonth);
  }
  async function deleteSelectedMatch(){
    if(!pendingDeleteMatchId)return;
    const deletedMatchId=pendingDeleteMatchId;
    const deletedMatch=state.adminMatches.find(match=>match.id===deletedMatchId)
      ||state.matches.find(match=>match.id===deletedMatchId)
      ||(state.currentMatch?.id===deletedMatchId?state.currentMatch:null);
    const invalidatedMonth=deletedMatch?.status==="published"?monthKey(deletedMatch.played_at):"";
    const button=$("#confirm-match-delete");
    button.disabled=true;
    const {error}=await supabase.rpc("delete_match",{match_id:deletedMatchId});
    button.disabled=false;
    if(error){toast(friendlyDbError(error));return;}
    $("#match-delete-modal").classList.add("hidden");
    pendingDeleteMatchId="";
    if(state.currentMatch?.id===deletedMatchId)state.currentMatch=null;
    removeDeletedMatchFromState(deletedMatchId,invalidatedMonth);
    renderPublic();
    if(state.user&&state.role)renderAdminData();
    let refreshed=false;
    try{
      refreshed=await loadAll();
    }catch(refreshError){
      console.error("Unable to refresh data after deleting a match.",refreshError);
    }
    if(!refreshed){
      removeDeletedMatchFromState(deletedMatchId,invalidatedMonth);
      renderPublic();
      if(state.user&&state.role)renderAdminData();
    }
    renderAdminMatchHistory();
    if($("#admin-history-detail").dataset.matchId===deletedMatchId){
      showAdminHistoryDirectory();
      $("#admin-page-title").textContent="Historique des matchs";
    }
    const monthNotice=invalidatedMonth
      ?" Les récompenses et la publication du mois doivent être confirmées à nouveau."
      :"";
    toast(refreshed
      ?`Match supprimé définitivement.${monthNotice}`
      :`Match supprimé. Les statistiques affichées sont corrigées, mais l'actualisation des autres données a échoué.${monthNotice}`);
  }
  async function reopenSelectedMatch(){
    if(!pendingEditMatchId)return;
    const matchId=pendingEditMatchId;
    const button=$("#confirm-match-edit");
    button.disabled=true;
    const {data,error}=await supabase.from("matches").update({status:"draft"}).eq("id",matchId).eq("status","published").select("id").maybeSingle();
    button.disabled=false;
    if(error){toast(friendlyDbError(error));return;}
    $("#match-edit-modal").classList.add("hidden");
    pendingEditMatchId="";
    if(!data){
      await loadAll();
      renderAdminMatchHistory();
      showAdminHistoryDirectory();
      $("#admin-page-title").textContent="Historique des matchs";
      toast("Ce match n'est plus publié. Rechargez la fiche avant de continuer.");
      return;
    }
    await loadAll();
    if(!state.adminMatches.some(match=>match.id===matchId)){
      showAdminHistoryDirectory();
      $("#admin-page-title").textContent="Historique des matchs";
      toast("Impossible de retrouver ce match après son ouverture en modification.");
      return;
    }
    openAdminMatch(matchId);
    toast("Match retiré temporairement des résultats publics. Republiez-le après vos modifications.");
  }
  function matchVisitorId(){
    const key="fp-match-visitor-id";
    let visitorId="";
    try{
      visitorId=localStorage.getItem(key)||"";
      if(!visitorId){
        visitorId=typeof window.crypto?.randomUUID==="function"
          ?window.crypto.randomUUID()
          :([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,character=>{
              const value=Number(character),random=Math.floor(Math.random()*16);
              return (value&0x3|random&0x8).toString(16);
            });
        localStorage.setItem(key,visitorId);
      }
    }catch(error){
      visitorId=typeof window.crypto?.randomUUID==="function"
        ?window.crypto.randomUUID()
        :([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,character=>{
            const value=Number(character),random=Math.floor(Math.random()*16);
            return (value&0x3|random&0x8).toString(16);
          });
    }
    return visitorId;
  }
  async function recordMatchView(matchId){
    if(!matchId||!supabase)return;
    await supabase.rpc("record_match_view",{target_match_id:matchId,visitor_id:matchVisitorId()});
  }
  async function loadMatchViewCount(matchId){
    if(!matchId||!supabase)return;
    const countElement=$("#match-view-count");
    if(!countElement)return;
    const {data,error}=await supabase.rpc("get_match_view_count",{target_match_id:matchId});
    if(error||typeof data!=="number"){countElement.textContent="—";return;}
    countElement.textContent=String(data);
  }
  async function copyShareUrl(url,statusElement,successMessage,toastMessage){
    try{
      if(!navigator.clipboard?.writeText)throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(url);
    }catch(error){
      console.warn("Clipboard API unavailable; using the browser copy fallback.",error);
      const input=document.createElement("textarea");
      input.value=url;input.setAttribute("readonly","");input.style.position="fixed";input.style.opacity="0";
      document.body.append(input);input.select();
      const copied=document.execCommand("copy");
      input.remove();
      if(!copied){msg(statusElement,"Copie impossible dans ce navigateur. Sélectionnez le lien manuellement.","error");toast("Copie du lien impossible.");return;}
    }
    msg(statusElement,successMessage,"success");
    toast(toastMessage);
  }
  async function copyMatchLink(id,statusElement=null){
    if(!id){msg(statusElement,"Lien du match indisponible.","error");return;}
    await copyShareUrl(matchUrl(id),statusElement,"Lien copié dans le presse-papiers.","Lien du match copié.");
  }
  async function copyMatchStatusLink(id,statusElement=null){
    if(!id){msg(statusElement,"Lien du match indisponible.","error");return;}
    await copyShareUrl(matchStatusUrl(id),statusElement,"Lien pour le statut copié dans le presse-papiers.","Lien pour le statut copié.");
  }
  async function copyMonthSummaryLink(key,statusElement=null){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key||"")){msg(statusElement,"Lien du résumé mensuel indisponible.","error");return;}
    await copyShareUrl(monthSummaryUrl(key),statusElement,"Lien du résumé mensuel copié dans le presse-papiers.","Lien du résumé mensuel copié.");
  }
  function isAppInstalled(){
    return window.matchMedia("(display-mode: standalone)").matches||
      window.matchMedia("(display-mode: fullscreen)").matches||
      window.navigator.standalone===true;
  }
  function isAppleMobile(){
    return /iPad|iPhone|iPod/.test(navigator.userAgent)||
      (navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  }
  function installInstructions(){
    if(isAppleMobile())return "Sur iPhone ou iPad, ouvrez ce site dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».";
    if(/Android/i.test(navigator.userAgent))return "Dans Chrome sur Android, ouvrez le menu ⋮ puis choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ».";
    if(/Edg/i.test(navigator.userAgent))return "Dans Microsoft Edge, ouvrez le menu ⋯, puis « Applications » et « Installer ce site comme une application ».";
    return "Dans Chrome, ouvrez le menu ⋮ puis choisissez « Installer Football Pisale » ou « Installer l'application ».";
  }
  function updateInstallPromptUi(){
    const instructions=$("#install-manual-instructions"),button=$("#install-app-button");
    instructions.textContent=installInstructions();
    instructions.classList.add("hidden");
    button.textContent=deferredInstallPrompt?"Installer maintenant":"Afficher les étapes d’installation";
  }
  function getInstallationId(){
    let id=localStorage.getItem("fp-installation-id");
    if(!id){
      id=(crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`);
      localStorage.setItem("fp-installation-id",id);
    }
    return id;
  }
  function installationPlatform(){
    return /Android/i.test(navigator.userAgent)?"android":isAppleMobile()?"ios":/Windows|Macintosh|Linux/i.test(navigator.userAgent)?"desktop":"other";
  }
  function offerInstallAfterMatch(){
    if(isAppInstalled()||sessionStorage.getItem("fp-install-dismissed")==="true"||sessionStorage.getItem("fp-install-offered")==="true")return;
    sessionStorage.setItem("fp-install-offered","true");
    updateInstallPromptUi();
    $("#install-modal").classList.remove("hidden");
  }
  async function confirmInstallation(platform="other"){
    if(!supabase)return;
    const installationId=getInstallationId();
    const {error}=await supabase.from("app_installations").upsert({installation_id:installationId,platform},{onConflict:"installation_id",ignoreDuplicates:true});
    if(error)throw error;
  }
  function urlBase64ToUint8Array(base64String){
    const padding="=".repeat((4-(base64String.length%4))%4);
    const base64=(base64String+padding).replace(/-/g,"+").replace(/_/g,"/");
    const raw=atob(base64);
    return Uint8Array.from([...raw].map(character=>character.charCodeAt(0)));
  }
  function notificationSupportMessage(){
    if(!window.isSecureContext)return "Les notifications nécessitent une connexion sécurisée.";
    if(isAppleMobile()&&!isAppInstalled())return "Sur iPhone/iPad, installez l’app depuis Safari (iOS/iPadOS 16.4+).";
    if(typeof window.Notification==="undefined"||typeof navigator.serviceWorker==="undefined"||typeof window.PushManager==="undefined")return "Ce navigateur ne prend pas en charge les notifications.";
    try{
      if(urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY||"").length!==65)return "Les notifications ne sont pas configurées.";
    }catch(error){
      console.error("Invalid public VAPID key configuration",error);
      return "Les notifications ne sont pas configurées.";
    }
    return "";
  }
  async function readyServiceWorker(){
    if(!("serviceWorker" in navigator))throw new Error("Ce navigateur ne prend pas en charge les service workers.");
    if(!serviceWorkerReadyPromise){
      serviceWorkerReadyPromise=(async()=>{
        const registration=await navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"});
        try{
          await registration.update();
          const updatedWorker=registration.installing||registration.waiting;
          if(updatedWorker&&updatedWorker.state!=="activated"){
            await new Promise((resolve,reject)=>{
              const handleStateChange=()=>{
                if(updatedWorker.state==="activated"){
                  updatedWorker.removeEventListener("statechange",handleStateChange);
                  resolve();
                }else if(updatedWorker.state==="redundant"){
                  updatedWorker.removeEventListener("statechange",handleStateChange);
                  reject(new Error("The updated service worker failed to activate."));
                }
              };
              updatedWorker.addEventListener("statechange",handleStateChange);
              handleStateChange();
            });
          }
        }catch(error){
          if(!registration.active)throw error;
          console.warn("Unable to apply the latest service worker update; using the active worker.",error);
        }
        const readyRegistration=await navigator.serviceWorker.ready;
        if(!readyRegistration.active)throw new Error("Le service worker n’est pas actif.");
        return readyRegistration;
      })().catch(error=>{
        serviceWorkerReadyPromise=null;
        throw error;
      });
    }
    return serviceWorkerReadyPromise;
  }
  function notificationPermissionHelp(){
    if(isAppleMobile())return "Réglages → Notifications → Football Pisale → Autoriser.";
    if(/Android/i.test(navigator.userAgent))return "Chrome → Paramètres du site → Notifications → Autoriser.";
    return "Ouvrez les réglages du site dans votre navigateur et autorisez les notifications.";
  }
  function setNotificationSettingsVisible(visible){
    $("#notification-settings-open").classList.toggle("hidden",!visible);
  }
  async function updateNotificationUi(){
    const title=$("#notification-title"),description=$("#notification-description"),status=$("#notification-modal-status"),enable=$("#notification-enable"),disable=$("#notification-disable"),help=$("#notification-platform-help");
    const unsupported=notificationSupportMessage();
    if(unsupported){
      setNotificationSettingsVisible(true);
      title.textContent="Notifications indisponibles";
      description.textContent=unsupported;
      msg(status,"");
      help.textContent="";
      enable.disabled=true;
      enable.classList.add("hidden");
      disable.disabled=true;
      disable.classList.add("hidden");
      return;
    }
    const permission=Notification.permission;
    if(permission==="denied"){
      setNotificationSettingsVisible(true);
      title.textContent="Notifications bloquées";
      description.textContent="Autorisez-les dans les réglages de votre appareil.";
      msg(status,"");
      help.textContent=notificationPermissionHelp();
      enable.disabled=true;
      enable.classList.add("hidden");
      disable.disabled=!pushSubscriptionAvailable;
      disable.classList.toggle("hidden",!pushSubscriptionAvailable);
      return;
    }
    if(permission==="default"){
      setNotificationSettingsVisible(true);
      title.textContent="Ne manquez rien";
      description.textContent="Recevez les nouveaux matchs et résumés dès leur publication.";
      msg(status,"");
      help.textContent="";
      enable.textContent="Activer les notifications";
      enable.disabled=false;
      enable.classList.remove("hidden");
      disable.disabled=true;
      disable.classList.add("hidden");
      return;
    }
    try{
      const registration=await readyServiceWorker();
      const subscription=await registration.pushManager.getSubscription();
      pushSubscriptionAvailable=Boolean(subscription);
    }catch(error){
      console.error("Unable to inspect push subscription",error);
      pushRegistrationState="error";
      pushRegistrationError=error?.message||"Le service de notifications n’est pas prêt.";
    }
    if(pushRegistrationState==="enabled"){
      setNotificationSettingsVisible(false);
      title.textContent="Notifications activées";
      description.textContent="Vous recevrez les nouveaux matchs et résumés.";
      msg(status,"");
      help.textContent="";
      enable.disabled=true;
      enable.classList.add("hidden");
    }else{
      setNotificationSettingsVisible(true);
      title.textContent="Activation incomplète";
      description.textContent="Impossible de terminer l’activation. Réessayez.";
      msg(status,"");
      help.textContent="";
      enable.textContent=pushRegistrationError?"Réessayer l’activation":"Activer les notifications";
      enable.disabled=false;
      enable.classList.remove("hidden");
    }
    disable.disabled=!pushSubscriptionAvailable;
    disable.classList.toggle("hidden",!pushSubscriptionAvailable);
  }
  async function enablePushNotifications(){
    const unsupported=notificationSupportMessage();
    if(unsupported){
      msg($("#notification-modal-status"),unsupported,"error");
      await updateNotificationUi();
      return;
    }
    if(Notification.permission==="denied"){
      localStorage.setItem("fp-notification-declined","true");
      await updateNotificationUi();
      return;
    }
    if(Notification.permission==="default"){
      const permission=await Notification.requestPermission();
      if(permission!=="granted"){
        if(permission==="denied")localStorage.setItem("fp-notification-declined","true");
        await updateNotificationUi();
        return;
      }
    }
    try{
      await registerPushSubscription();
      $("#notification-modal").classList.add("hidden");
      return;
    }catch(error){
      console.error("Unable to register push subscription",error);
      pushRegistrationState="error";
      pushRegistrationError=error?.message||"Erreur inconnue.";
    }
    await updateNotificationUi();
  }
  async function registerPushSubscription(){
    if(!supabase)throw new Error("Le service Football Pisale n’est pas configuré.");
    if(Notification.permission!=="granted")throw new Error("L’autorisation de notification n’est pas accordée.");
    const registration=await readyServiceWorker();
    let subscription=await registration.pushManager.getSubscription();
    if(!subscription){
      subscription=await registration.pushManager.subscribe({
        userVisibleOnly:true,
        applicationServerKey:urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY)
      });
    }
    pushSubscriptionAvailable=true;
    const {data,error}=await supabase.functions.invoke("push-notifications",{
      body:{
        action:"register",
        installation_id:getInstallationId(),
        subscription:subscription.toJSON(),
        unsubscribe_token:localStorage.getItem("fp-push-unsubscribe-token")||"",
        platform:/Android/i.test(navigator.userAgent)?"android":isAppleMobile()?"ios":"desktop",
        user_agent:navigator.userAgent
      }
    });
    if(error)throw error;
    if(data?.success!==true||typeof data.unsubscribe_token!=="string"||!/^[a-f0-9]{64}$/i.test(data.unsubscribe_token)){
      throw new Error("Le serveur n’a pas confirmé l’enregistrement de cet appareil.");
    }
    localStorage.setItem("fp-push-unsubscribe-token",data.unsubscribe_token);
    localStorage.setItem("fp-push-endpoint",subscription.endpoint);
    localStorage.removeItem("fp-notification-declined");
    pushRegistrationState="enabled";
    pushRegistrationError="";
    setNotificationSettingsVisible(false);
    return true;
  }
  async function disablePushNotifications(){
    if(!supabase)return;
    let endpoint="";
    if("serviceWorker" in navigator){
      const registration=await readyServiceWorker();
      const subscription=await registration.pushManager.getSubscription();
      if(subscription){
        endpoint=subscription.endpoint||"";
        await subscription.unsubscribe();
      }
    }
    const unsubscribeToken=localStorage.getItem("fp-push-unsubscribe-token")||"";
    if(!endpoint)endpoint=localStorage.getItem("fp-push-endpoint")||"";
    const {error}=await supabase.functions.invoke("push-notifications",{
      body:{
        action:"disable",
        installation_id:getInstallationId(),
        endpoint,
        unsubscribe_token:unsubscribeToken
      }
    });
    if(error)throw error;
    localStorage.removeItem("fp-push-unsubscribe-token");
    localStorage.removeItem("fp-push-endpoint");
    localStorage.setItem("fp-notification-declined","true");
    pushRegistrationState="disabled";
    pushRegistrationError="";
    pushSubscriptionAvailable=false;
    setNotificationSettingsVisible(true);
    toast("Notifications désactivées sur cet appareil.");
    await updateNotificationUi();
  }
  async function initializeNotificationOnboarding(){
    const installed=isAppInstalled();
    const permission=typeof window.Notification==="undefined"?"unsupported":Notification.permission;
    if(!installed&&permission!=="granted")return;
    setNotificationSettingsVisible(true);
    const unsupported=notificationSupportMessage();
    if(unsupported){
      if(!installed)return;
      await updateNotificationUi();
      $("#notification-modal").classList.remove("hidden");
      return;
    }
    if(permission==="denied"){
      if(!installed)return;
      await updateNotificationUi();
      if(localStorage.getItem("fp-notification-denied-guidance-seen")!=="true"){
        localStorage.setItem("fp-notification-denied-guidance-seen","true");
        $("#notification-modal").classList.remove("hidden");
      }
      return;
    }
    if(permission==="granted"){
      try{
        await registerPushSubscription();
      }catch(error){
        console.error("Unable to restore granted push subscription",error);
        pushRegistrationState="error";
        pushRegistrationError=error?.message||"Erreur inconnue.";
        await updateNotificationUi();
        if(installed)$("#notification-modal").classList.remove("hidden");
      }
      return;
    }
    if(!installed)return;
    await updateNotificationUi();
    $("#notification-modal").classList.remove("hidden");
  }
  async function sendNotificationCampaign(action,payload){
    if(!supabase)return;
    try{
      const {data,error}=await supabase.functions.invoke("push-notifications",{body:{action,...payload}});
      if(error){
        console.error(`Unable to send ${action} notification`,error);
      }else if(data?.success!==true){
        console.error(`Notification request was not completed for ${action}`,data);
      }
    }catch(error){
      console.error(`Unable to send ${action} notification`,error);
    }
  }
  function setupPwa(){
    if(isAppInstalled()){
      confirmInstallation(installationPlatform()).catch(error=>console.error("Unable to record installed app launch",error));
    }
    if("serviceWorker" in navigator){
      window.addEventListener("load",()=>readyServiceWorker().catch(error=>console.error("Service worker registration failed",error)));
    }
    window.addEventListener("beforeinstallprompt",event=>{
      event.preventDefault();
      deferredInstallPrompt=event;
      if(!$("#install-modal").classList.contains("hidden"))updateInstallPromptUi();
    });
    window.addEventListener("appinstalled",()=>{
      deferredInstallPrompt=null;
      $("#install-modal").classList.add("hidden");
      confirmInstallation(installationPlatform())
        .catch(error=>console.error("Unable to record app installation",error));
      toast("Football Pisale installé.");
    });
  }
  function scheduleNotificationOnboarding(){
    window.setTimeout(()=>initializeNotificationOnboarding().catch(error=>{
      console.error("Unable to initialize notification onboarding",error);
      msg($("#notification-modal-status"),"Impossible de vérifier l’état des notifications. Ouvrez les réglages pour réessayer.","error");
      $("#notification-modal").classList.remove("hidden");
    }),0);
  }
  async function init(){
    setupPwa();
    const saved=localStorage.getItem("fp-theme");setTheme(saved||"light",false);
    const initialParams=new URLSearchParams(location.search);
    const inviteAcceptance=initialParams.get("invite")==="accept";
    const initialRoute=initialParams.has("match")?"match":initialParams.has("team")?"team":initialParams.has("player")?"player":initialParams.has("month")?"month":null;
    if(initialRoute&&!initialParams.has("admin"))showPublicLoadPending(initialRoute);
    document.addEventListener("error",event=>{
      if(event.target.matches?.(".team-badge-logo,.player-avatar-photo"))event.target.hidden=true;
    },true);
    $("#theme-toggle").addEventListener("click",toggleTheme);
    $("#admin-theme-toggle").addEventListener("click",toggleTheme);
    $("#notification-settings-open").addEventListener("click",async()=>{
      $("#notification-modal").classList.remove("hidden");
      await updateNotificationUi();
    });
    $$("[data-close-notification]").forEach(button=>button.addEventListener("click",()=>{
      $("#notification-modal").classList.add("hidden");
    }));
    $("#notification-enable").addEventListener("click",async()=>{
      try{await enablePushNotifications();}
      catch(error){console.error("Unable to enable push notifications",error);msg($("#notification-modal-status"),"Impossible d'activer les notifications. Vérifiez la configuration VAPID.","error");}
    });
    $("#notification-disable").addEventListener("click",async()=>{
      try{await disablePushNotifications();}
      catch(error){console.error("Unable to disable push notifications",error);msg($("#notification-modal-status"),"Impossible de désactiver les notifications.","error");}
    });
    $("#mobile-menu").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
    $$(".nav-link").forEach(b=>b.addEventListener("click",()=>navigatePublicView(b.dataset.view)));
    $("#admin-open").addEventListener("click",()=>state.user&&state.role?showAdminPage("dashboard"):openAdminModal());
    $$("[data-close-modal]").forEach(b=>b.addEventListener("click",closeAdminModal));
    $("#admin-sidebar-toggle").addEventListener("click",()=>{$("#admin-sidebar").classList.toggle("open");$("#admin-sidebar-backdrop").classList.toggle("hidden");});
    $("#admin-sidebar-backdrop").addEventListener("click",()=>{$("#admin-sidebar").classList.remove("open");$("#admin-sidebar-backdrop").classList.add("hidden");});
    $("#admin-back-to-site").addEventListener("click",showPublicSite);
    document.addEventListener("click",e=>{
      if(e.target.closest("[data-retry-team-load]"))loadAll();
      const confirmAwards=e.target.closest("[data-confirm-monthly-awards]");
      if(confirmAwards){confirmMonthlyAwards(confirmAwards.dataset.confirmMonthlyAwards,confirmAwards);return;}
      const publishSummary=e.target.closest("[data-publish-monthly-summary]");
      if(publishSummary){publishMonthlySummary(publishSummary.dataset.publishMonthlySummary,publishSummary);return;}
      const copyMonth=e.target.closest("[data-copy-month-summary]");
      if(copyMonth){e.preventDefault();copyMonthSummaryLink(copyMonth.dataset.copyMonthSummary,$("#month-share-status"));return;}
      const nav=e.target.closest("[data-admin-page]");if(nav){e.preventDefault();showAdminPage(nav.dataset.adminPage);}
      const publicView=e.target.closest("[data-go]");if(publicView){e.preventDefault();navigatePublicView(publicView.dataset.go);return;}
      const match=e.target.closest("[data-match]");if(match){e.preventDefault();openMatch(match.dataset.match);}
      const publicTeam=e.target.closest("[data-team]");if(publicTeam){e.preventDefault();openTeam(publicTeam.dataset.team);}
      const publicPlayer=e.target.closest("[data-player]");if(publicPlayer){e.preventDefault();openPlayer(publicPlayer.dataset.player);}
      const copyPublic=e.target.closest("[data-copy-match]");if(copyPublic){e.preventDefault();copyMatchLink(copyPublic.dataset.copyMatch,$("#match-share-status")||null);}
      const copyMatchStatus=e.target.closest("[data-copy-match-status]");if(copyMatchStatus){e.preventDefault();copyMatchStatusLink(copyMatchStatus.dataset.copyMatchStatus,$("#match-share-status")||null);}
      const edit=e.target.closest("[data-edit-match]");if(edit)openAdminMatch(edit.dataset.editMatch);
      const viewMatch=e.target.closest("[data-view-match]");if(viewMatch)renderHistoryDetail(viewMatch.dataset.viewMatch);
      const team=e.target.closest("[data-open-team]");if(team){showAdminPage("teams");renderTeamProfile(team.dataset.openTeam);}
      const teamPlayers=e.target.closest("[data-team-players]");if(teamPlayers){
        showAdminPage("players");
        showPlayerDirectory();
        $("#admin-player-search").value="";
        $("#admin-player-team-filter").value=teamPlayers.dataset.teamPlayers;
        $("#admin-player-status-filter").value="";
        renderAdminPlayers();
      }
      const teamHistory=e.target.closest("[data-team-history]");if(teamHistory){
        $("#admin-match-team-filter").value=teamHistory.dataset.teamHistory;
        showAdminPage("history");
      }
      const addPlayerToTeam=e.target.closest("[data-add-player-to-team]");if(addPlayerToTeam)openPlayerForm(null,addPlayerToTeam.dataset.addPlayerToTeam);
      const editTeam=e.target.closest("[data-edit-team]");if(editTeam)editTeamForm(editTeam.dataset.editTeam);
      if(e.target.closest("[data-back-team-list]"))showTeamDirectory();
      const player=e.target.closest("[data-open-player]");if(player){showAdminPage("players");renderPlayerProfile(player.dataset.openPlayer);}
      const editPlayer=e.target.closest("[data-edit-player]");if(editPlayer)editPlayerForm(editPlayer.dataset.editPlayer);
      if(e.target.closest("[data-back-player-list]")){state.currentPlayerId=null;showPlayerDirectory();}
      if(e.target.closest("[data-change-player-photo]"))$("#player-photo-input").click();
      if(e.target.closest("[data-remove-player-photo]"))removePlayerPhoto();
      const togglePlayerHistory=e.target.closest("[data-toggle-player-history]");if(togglePlayerHistory){state.playerHistoryExpanded=!state.playerHistoryExpanded;renderPlayerProfile(togglePlayerHistory.dataset.togglePlayerHistory);}
      const dele=e.target.closest("[data-delete-event]");if(dele)deleteEvent(dele.dataset.deleteEvent);
      const deleteMatch=e.target.closest("[data-delete-match]");if(deleteMatch){pendingDeleteMatchId=deleteMatch.dataset.deleteMatch;$("#match-delete-modal").classList.remove("hidden");}
      if(e.target.closest("[data-close-match-delete]")){$("#match-delete-modal").classList.add("hidden");pendingDeleteMatchId="";}
      const reopenMatch=e.target.closest("[data-reopen-match]");if(reopenMatch){pendingEditMatchId=reopenMatch.dataset.reopenMatch;$("#match-edit-modal").classList.remove("hidden");}
      if(e.target.closest("[data-close-match-edit]")){$("#match-edit-modal").classList.add("hidden");pendingEditMatchId="";}
      const deleteGoalButton=e.target.closest("[data-delete-goal]");if(deleteGoalButton)deleteGoal(deleteGoalButton.dataset.deleteGoal);
      const chooseMvp=e.target.closest("[data-select-mvp]");if(chooseMvp){$("#mvp-player").value=chooseMvp.dataset.selectMvp;renderPotm();renderMatchReview();msg($("#publish-message"),"Sélection enregistrée dans le brouillon. Confirmez à l'étape suivante.","success");}
      const wizardStep=e.target.closest("[data-wizard-goto]");if(wizardStep)navigateWizardTo(Number(wizardStep.dataset.wizardGoto));
      const approve=e.target.closest("[data-approve]");if(approve)approveRequest(approve.dataset.approve,approve.dataset.email);
      const statusButton=e.target.closest("[data-set-admin-status]");if(statusButton)setAdminStatus(statusButton.dataset.setAdminStatus,statusButton.dataset.approved==="true");
      const deleteAdmin=e.target.closest("[data-delete-admin]");if(deleteAdmin)deleteAdminAccount(deleteAdmin.dataset.deleteAdmin);
      if(e.target.closest("[data-close-history-detail]")){showAdminHistoryDirectory();$("#admin-page-title").textContent="Historique des matchs";}
      if(e.target.closest("[data-close-team-form]"))$("#team-form").classList.add("hidden");
      if(e.target.closest("[data-close-player-form]"))closePlayerModal();
    });
    $("#login-form").addEventListener("submit",login);
    $("#access-form").addEventListener("submit",requestAccess);
    $("#invite-password-form").addEventListener("submit",acceptInvitePassword);
    $("#invite-back-to-login").addEventListener("click",returnToLogin);
    $("#scoring-settings-form").addEventListener("submit",saveScoringSettings);
    $("#admin-invite-form").addEventListener("submit",inviteAdmin);
    $("#extra-event-type").addEventListener("change",renderAdditionalEventOptions);
    $("#add-match-extra-event").addEventListener("click",addMatchExtraEvent);
    $("#logout-btn").addEventListener("click",async()=>{const {error}=await supabase.auth.signOut();if(error){toast(error.message);return;}state.user=null;state.role=null;updateAdminUI();toast("Déconnexion réussie.");});
    $("#team-create-open").addEventListener("click",()=>openTeamForm());
    $("#admin-team-search").addEventListener("input",renderAdminTeams);
    $("#player-create-open").addEventListener("click",()=>openPlayerForm());
    $("#new-match-button").addEventListener("click",()=>{
      if($("#match-form").elements.id.value&&!confirm("Abandonner les modifications non enregistrées de ce brouillon ?"))return;
      resetMatchForm();
    });
    $("#cancel-match").addEventListener("click",()=>{
      if(!confirm("Annuler cette saisie ? Les modifications non enregistrées seront perdues. Le brouillon déjà enregistré sera conservé."))return;
      resetMatchForm();
    });
    $("#team-form").addEventListener("submit",saveTeam);
    $("#player-admin-form").addEventListener("submit",savePlayer);
    $("#player-photo-input").addEventListener("change",previewSelectedPlayerPhoto);
    document.addEventListener("keydown",event=>{
      if(event.key==="Escape"&&!$("#player-modal").classList.contains("hidden"))closePlayerModal();
    });
    $("#admin-player-search").addEventListener("input",renderAdminPlayers);
    $("#admin-player-team-filter").addEventListener("change",renderAdminPlayers);
    $("#admin-player-status-filter").addEventListener("change",renderAdminPlayers);
    $("#public-player-search").addEventListener("input",renderPlayerDirectory);
    $("#public-player-team-filter").addEventListener("change",renderPlayerDirectory);
    $("#month-summary-month").addEventListener("change",event=>renderMonthSummary(event.target.value,true));
    $("#ranking-sort").addEventListener("change",()=>renderRankings());
    ["admin-match-team-filter","admin-match-status-filter","admin-match-date-from","admin-match-date-to"].forEach(id=>$("#"+id).addEventListener("change",renderAdminMatchHistory));
    $("#match-form").addEventListener("submit",event=>{
      if(state.wizardStep===1)createMatch(event);
      else event.preventDefault();
    });
    $("#wizard-next").addEventListener("click",advanceWizard);
    $("#wizard-back").addEventListener("click",()=>setWizardStep(state.wizardStep-1));
    $("#save-match-draft").addEventListener("click",saveMatchDraft);
    $("#match-participant-selector").addEventListener("change",event=>{
      const selectAll=event.target.closest("[data-select-all-team]");
      if(selectAll){
        const teamPlayers=$$("[data-match-player]",$("#match-participant-selector")).filter(input=>input.dataset.playerTeam===selectAll.dataset.selectAllTeam);
        teamPlayers.forEach(input=>{input.checked=selectAll.checked;});
      }
      if(selectAll||event.target.matches("[data-match-player]"))syncMatchParticipantControls();
    });
    $("#match-form select[name=home_team]").addEventListener("change",event=>{
      const away=$("#match-form select[name=away_team]");
      away.querySelectorAll("option").forEach(option=>{option.disabled=option.value===event.currentTarget.value;});
      if(away.value===event.currentTarget.value)away.value=[...away.options].find(option=>!option.disabled)?.value||"";
      renderWizardScoreboard();
      renderMatchParticipants();
    });
    $("#match-form select[name=away_team]").addEventListener("change",()=>{
      renderWizardScoreboard();
      renderMatchParticipants();
    });
    ["#score-home","#score-away"].forEach(selector=>$(selector).addEventListener("input",()=>{
      renderWizardScoreboard();
      if(state.wizardStep===3){renderGoalForms();renderAdditionalEventOptions();}
    }));
    $("#mvp-player").addEventListener("change",()=>{renderPotm();renderMatchReview();});
    $("#publish-match").addEventListener("click",publishMatch);
    $("#confirm-match-edit").addEventListener("click",reopenSelectedMatch);
    $("#copy-match-link").addEventListener("click",()=>copyMatchLink($("#view-published-match").dataset.match,$("#copy-match-status")));
    $("#confirm-match-delete").addEventListener("click",deleteSelectedMatch);
    $$("[data-close-install]").forEach(button=>button.addEventListener("click",()=>{
      sessionStorage.setItem("fp-install-dismissed","true");
      $("#install-modal").classList.add("hidden");
    }));
    $("#install-app-button").addEventListener("click",async()=>{
      const instructions=$("#install-manual-instructions"),button=$("#install-app-button");
      if(!deferredInstallPrompt){
        instructions.textContent=installInstructions();
        instructions.classList.toggle("hidden");
        button.textContent=instructions.classList.contains("hidden")?"Afficher les étapes d’installation":"Masquer les étapes";
        return;
      }
      const installPrompt=deferredInstallPrompt;
      deferredInstallPrompt=null;
      button.disabled=true;
      try{
        await installPrompt.prompt();
        const choice=await installPrompt.userChoice;
        if(choice.outcome==="dismissed"){
          sessionStorage.setItem("fp-install-dismissed","true");
          $("#install-modal").classList.add("hidden");
        }else{
          $("#install-modal").classList.add("hidden");
        }
      }catch(error){
        console.error("Unable to open the browser installation prompt",error);
        instructions.textContent=`Le navigateur n'a pas pu ouvrir l'installation automatique. ${installInstructions()}`;
        instructions.classList.remove("hidden");
        button.textContent="Masquer les étapes";
      }finally{
        button.disabled=false;
      }
    });
    $("#view-published-match").addEventListener("click",()=>{
      const id=$("#view-published-match").dataset.match;
      if(!id)return;
      showPublicSite();openMatch(id);
    });
    if(!supabase){
      renderSetupNotice();
      const params=new URLSearchParams(location.search);
      const route=params.has("match")?"match":params.has("team")?"team":params.has("player")?"player":params.has("month")?"month":null;
      if(route)showPublicLoadError(route);
      if(inviteAcceptance){
        openInvitePasswordPanel();
        msg($("#invite-password-message"),"Le service de connexion n'est pas configuré. Contactez le propriétaire du site.","error");
      }
      scheduleNotificationOnboarding();
      return;
    }
    const requestedAdmin=new URLSearchParams(location.search).has("admin");
    await refreshUser();
    const dataLoaded=await loadAll();
    if(state.user&&state.role&&!$("#match-form").elements.id.value)resetMatchForm();
    supabase.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_IN"&&loginInProgress)return;
      if(!["SIGNED_IN","SIGNED_OUT","USER_UPDATED"].includes(event))return;
      // Supabase auth callbacks run under its lock; defer session queries until the lock is released.
      window.setTimeout(()=>{
        refreshUser().then(loadAll).then(()=>{
          if(new URLSearchParams(location.search).get("invite")==="accept")openInvitePasswordPanel();
        }).catch(error=>{
          console.error("Unable to refresh application after an auth state change",error);
          toast("Impossible de mettre à jour la session. Rechargez la page.");
        });
      },0);
    });
    if(inviteAcceptance){
      openInvitePasswordPanel();
      scheduleNotificationOnboarding();
      return;
    }
    if(requestedAdmin&&!state.user)openAdminModal();
    const params=new URLSearchParams(location.search);
    if(!params.has("admin")){
      const route=params.has("match")?"match":params.has("team")?"team":params.has("player")?"player":params.has("month")?"month":null;
      if(route){
        if(!dataLoaded)showPublicLoadError(route);
        else if(route==="match")openMatch(params.get("match"),false);
        else if(route==="team")openTeam(params.get("team"),false);
        else if(route==="player")openPlayer(params.get("player"),false);
        else renderMonthSummary(params.get("month"));
      }
    }
    scheduleNotificationOnboarding();
  }
  async function login(e){
    e.preventDefault();
    const form=e.currentTarget;
    const button=form.querySelector('button[type="submit"]');
    const f=new FormData(form);
    const email=String(f.get("email")||"").trim().toLowerCase();
    const password=String(f.get("password")||"");
    if(!email||!password){
      msg($("#login-message"),"Saisissez votre adresse e-mail et votre mot de passe.","error");
      return;
    }
    button.disabled=true;
    loginInProgress=true;
    msg($("#login-message"),"Connexion en cours…");
    let error;
    try{
      ({error}=await supabase.auth.signInWithPassword({email,password}));
    }catch(requestError){
      console.error("Supabase login request failed",requestError);
      msg($("#login-message"),"Impossible de contacter Supabase. Vérifiez votre connexion et réessayez.","error");
      return;
    }finally{
      loginInProgress=false;
      button.disabled=false;
    }
    if(error){
      console.error("Supabase login failed",error);
      msg($("#login-message"),error.message==="Invalid login credentials"
        ?"Adresse e-mail ou mot de passe incorrect."
        :error.message,"error");
      return;
    }
    msg($("#login-message"),"Vérification des droits administrateur…");
    await refreshUser();
    if(state.user&&state.role){
      showAdminPage("dashboard");
      msg($("#login-message"),"Connexion réussie.","success");
      await loadAll();
      toast(state.role==="owner"
        ?"Connexion réussie. Compte propriétaire."
        :"Connexion réussie. Compte administrateur.");
    }else{
      msg($("#login-message"),"Ce compte ne dispose pas d'un accès administrateur approuvé.","error");
    }
  }
  function openAdminModal(){
    $("#admin-modal").setAttribute("aria-labelledby","admin-title");
    $("#auth-panel").classList.remove("invite-setup");
    $("#invite-password-panel").classList.add("hidden");
    $("#login-form").reset();
    $("#access-form").reset();
    msg($("#login-message"),"");
    msg($("#access-message"),"");
    $("#admin-modal").classList.remove("hidden");
  }
  function closeAdminModal(){
    $("#admin-modal").setAttribute("aria-labelledby","admin-title");
    $("#auth-panel").classList.remove("invite-setup");
    $("#invite-password-panel").classList.add("hidden");
    $("#login-form").reset();
    $("#access-form").reset();
    msg($("#login-message"),"");
    msg($("#access-message"),"");
    $("#admin-modal").classList.add("hidden");
  }
  function openInvitePasswordPanel(){
    const submit=$("#invite-password-submit");
    $("#auth-panel").classList.add("invite-setup");
    $("#invite-password-panel").classList.remove("hidden");
    $("#admin-modal").classList.remove("hidden");
    $("#admin-modal").setAttribute("aria-labelledby","invite-password-title");
    if(state.user){
      submit.disabled=false;
      msg($("#invite-password-message"),"");
    }else{
      submit.disabled=true;
      msg($("#invite-password-message"),"Ce lien d'invitation est invalide ou expiré. Retournez à la connexion et demandez une nouvelle invitation.","error");
    }
  }
  function returnToLogin(){
    const url=new URL(location.href);
    url.searchParams.delete("invite");
    url.hash="";
    history.replaceState(history.state,"",url);
    $("#admin-modal").setAttribute("aria-labelledby","admin-title");
    $("#invite-password-panel").classList.add("hidden");
    $("#auth-panel").classList.remove("invite-setup");
    if(!state.user)$("#auth-panel").classList.remove("hidden");
  }
  async function acceptInvitePassword(event){
    event.preventDefault();
    const form=event.currentTarget;
    if(!state.user){
      msg($("#invite-password-message"),"Ce lien d'invitation est invalide ou expiré. Demandez une nouvelle invitation.","error");
      return;
    }
    if(!form.reportValidity())return;
    const fields=new FormData(form),password=String(fields.get("password")||""),confirmation=String(fields.get("password_confirmation")||"");
    if(password!==confirmation){
      msg($("#invite-password-message"),"Les deux mots de passe ne correspondent pas.","error");
      return;
    }
    const button=$("#invite-password-submit");
    button.disabled=true;
    msg($("#invite-password-message"),"Création du mot de passe…");
    try{
      const {error}=await supabase.auth.updateUser({password});
      if(error){
        console.error("Unable to set invited administrator password",error);
        msg($("#invite-password-message"),error.message||"Impossible de créer le mot de passe.","error");
        return;
      }
      await refreshUser();
      if(!state.user||!state.role){
        msg($("#invite-password-message"),"Le mot de passe a été créé, mais ce compte n'a pas d'accès administrateur actif. Contactez le propriétaire.","error");
        return;
      }
      form.reset();
      $("#invite-password-panel").classList.add("hidden");
      $("#auth-panel").classList.remove("invite-setup");
      $("#admin-modal").classList.add("hidden");
      const url=new URL(location.href);
      url.searchParams.delete("invite");
      url.hash="";
      history.replaceState({},"",url);
      await loadAll();
      showAdminPage("dashboard");
      toast("Mot de passe créé. Bienvenue dans l'administration.");
    }catch(error){
      console.error("Unexpected error while completing administrator invitation",error);
      msg($("#invite-password-message"),"Impossible de terminer l'invitation. Réessayez ou demandez un nouveau lien.","error");
    }finally{
      button.disabled=false;
    }
  }
  async function requestAccess(e){
    e.preventDefault();
    const email=new FormData(e.currentTarget).get("email").trim().toLowerCase();
    if(!email){msg($("#access-message"),"Saisissez une adresse e-mail.","error");return;}
    const button=e.currentTarget.querySelector('button[type="submit"]');
    button.disabled=true;
    const {data,error}=await supabase.rpc("submit_admin_access_request",{requested_email:email});
    button.disabled=false;
    if(error){msg($("#access-message"),friendlyDbError(error),"error");return;}
    if(data==="approved")msg($("#access-message"),"Cette adresse est déjà approuvée.","success");
    else msg($("#access-message"),"Demande envoyée. Le propriétaire doit l'approuver.", "success");
  }
  function openTeamForm(team=null){
    const form=$("#team-form");form.reset();form.elements.id.value=team?.id||"";
    form.elements.name.value=team?.name||"";form.elements.short_name.value=team?.short_name||"";
    $("#team-form-title").textContent=team?"Modifier l'équipe":"Ajouter une équipe";
    msg($("#team-message"),"");form.classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"center"});
  }
  function editTeamForm(id){const team=state.teams.find(item=>item.id===id);if(team)openTeamForm(team);}
  async function saveTeam(e){
    e.preventDefault();
    const form=e.currentTarget,fields=new FormData(form),id=String(fields.get("id")||"");
    const previousLogoUrl=id?state.teams.find(team=>team.id===id)?.logo_url:null;
    const payload={name:String(fields.get("name")||"").trim(),short_name:String(fields.get("short_name")||"").trim()||null};
    let teamId=id;
    if(id){
      const {error}=await supabase.from("teams").update(payload).eq("id",id);
      if(error){msg($("#team-message"),friendlyDbError(error),"error");return;}
    }else{
      const {data,error}=await supabase.from("teams").insert(payload).select("id").single();
      if(error){msg($("#team-message"),friendlyDbError(error),"error");return;}
      teamId=data.id;
    }
    const logoFile=form.elements.logo_file.files[0];
    if(logoFile){
      let logoUrl=null;
      try{
        logoUrl=await uploadProfileImage("teams",teamId,logoFile);
        const {error}=await supabase.from("teams").update({logo_url:logoUrl}).eq("id",teamId);
        if(error)throw error;
      }catch(error){
        let detail=imageUploadError(error);
        if(logoUrl){
          try{await deleteProfileImage("teams",teamId,logoUrl);}
          catch(cleanupError){console.error("Unable to remove an unlinked team logo",cleanupError);detail+=` Le fichier temporaire n'a pas pu être supprimé : ${imageUploadError(cleanupError)}`;}
        }
        form.elements.id.value=teamId;
        msg($("#team-message"),`Équipe enregistrée, mais le logo n'a pas été sauvegardé : ${detail}`,"error");
        await loadAll();
        return;
      }
      if(previousLogoUrl){
        try{await deleteProfileImage("teams",teamId,previousLogoUrl);}
        catch(error){
          form.elements.id.value=teamId;
          msg($("#team-message"),`Logo mis à jour, mais l'ancienne image n'a pas pu être supprimée : ${imageUploadError(error)}`,"error");
          await loadAll();
          return;
        }
      }
    }
    msg($("#team-message"),"Équipe enregistrée.","success");form.reset();form.classList.add("hidden");await loadAll();toast("Équipe enregistrée.");
  }
  function clearPlayerPhotoObjectUrl(){
    if(playerPhotoObjectUrl)URL.revokeObjectURL(playerPhotoObjectUrl);
    playerPhotoObjectUrl=null;
  }
  function showPlayerPhotoPreview(source,label){
    $("#player-photo-preview-image").src=source;
    $("#player-photo-filename").textContent=label;
    $("#player-photo-dropzone").classList.add("hidden");
    $("#player-photo-preview").classList.remove("hidden");
  }
  function previewSelectedPlayerPhoto(event){
    const input=event.currentTarget,file=input.files[0];
    if(!file)return;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024){
      input.setCustomValidity("Choisissez une image PNG, JPG ou WebP de 5 Mo maximum.");
      input.value="";
      msg($("#player-message"),"Choisissez une image PNG, JPG ou WebP de 5 Mo maximum.","error");
      return;
    }
    input.setCustomValidity("");
    clearPlayerPhotoObjectUrl();
    playerPhotoObjectUrl=URL.createObjectURL(file);
    $("#player-admin-form").elements.remove_photo.value="false";
    showPlayerPhotoPreview(playerPhotoObjectUrl,file.name);
    msg($("#player-message"),"");
  }
  function removePlayerPhoto(){
    $("#player-photo-input").value="";
    $("#player-photo-input").setCustomValidity("");
    $("#player-admin-form").elements.remove_photo.value="true";
    clearPlayerPhotoObjectUrl();
    $("#player-photo-preview-image").removeAttribute("src");
    $("#player-photo-filename").textContent="";
    $("#player-photo-preview").classList.add("hidden");
    $("#player-photo-dropzone").classList.remove("hidden");
  }
  function closePlayerModal(){
    $("#player-modal").classList.add("hidden");
    document.body.classList.remove("player-modal-open");
    const form=$("#player-admin-form");
    form.reset();
    form.elements.team_id.disabled=false;
    form.elements.name.setCustomValidity("");
    clearPlayerPhotoObjectUrl();
    $("#player-photo-preview-image").removeAttribute("src");
    $("#player-photo-filename").textContent="";
    $("#player-photo-preview").classList.add("hidden");
    $("#player-photo-dropzone").classList.remove("hidden");
    msg($("#player-message"),"");
    form.querySelector('[type="submit"]').disabled=false;
    state.playerFormTeamId=null;
    state.playerFormReturnTeamId=null;
    state.playerFormReturnProfileId=null;
  }
  function openPlayerForm(player=null,teamId=""){
    const form=$("#player-admin-form");
    clearPlayerPhotoObjectUrl();
    form.reset();
    form.elements.photo_file.setCustomValidity("");
    form.elements.id.value=player?.id||"";
    form.elements.remove_photo.value="false";
    form.elements.name.setCustomValidity("");
    $("#player-photo-preview-image").removeAttribute("src");
    $("#player-photo-filename").textContent="";
    $("#player-photo-preview").classList.add("hidden");
    $("#player-photo-dropzone").classList.remove("hidden");
    state.playerFormTeamId=!player&&teamId?teamId:null;
    state.playerFormReturnTeamId=teamId||null;
    state.playerFormReturnProfileId=player&&state.currentPlayerId===player.id?player.id:null;
    form.elements.name.value=player?.name||"";
    form.elements.team_id.value=player?.team_id||teamId||"";
    form.elements.team_id.disabled=Boolean(state.playerFormTeamId);
    const selectedPositions=playerPositions(player);
    form.querySelectorAll('input[name="position"]').forEach(input=>{
      input.checked=selectedPositions.includes(input.value);
    });
    form.elements.is_starter.checked=player?Boolean(player.is_starter):true;
    form.elements.active.value=player?.active===false?"false":"true";
    if(player?.photo_url)showPlayerPhotoPreview(player.photo_url,"Photo actuelle");
    $("#player-form-title").textContent=player?"Modifier un joueur":"Ajouter un joueur";
    $("#player-form-description").textContent=player?"Modifiez les informations du joueur.":"Enregistrez un nouveau joueur dans l'équipe.";
    msg($("#player-message"),"");
    $("#player-modal").classList.remove("hidden");
    document.body.classList.add("player-modal-open");
    form.elements.name.focus();
  }
  function editPlayerForm(id){const player=state.adminPlayers.find(item=>item.id===id);if(player)openPlayerForm(player);}
  async function savePlayer(e){
    e.preventDefault();
    const form=e.currentTarget,nameInput=form.elements.name;
    nameInput.setCustomValidity(nameInput.value.trim()?"":"Saisissez le nom complet du joueur.");
    if(!form.reportValidity())return;
    const fields=new FormData(form),id=String(fields.get("id")||""),photoFile=form.elements.photo_file.files[0];
    const previousPhotoUrl=id?state.adminPlayers.find(player=>player.id===id)?.photo_url:null;
    if(photoFile&&(!["image/jpeg","image/png","image/webp"].includes(photoFile.type)||photoFile.size>5*1024*1024)){
      msg($("#player-message"),"Choisissez une image PNG, JPG ou WebP de 5 Mo maximum.","error");
      return;
    }
    const positions=[...form.querySelectorAll('input[name="position"]:checked')].map(input=>input.value);
    if(!positions.length){msg($("#player-message"),"Sélectionnez au moins un poste.","error");return;}
    const payload={
      name:nameInput.value.trim(),
      team_id:state.playerFormTeamId||form.elements.team_id.value,
      position:positions[0],
      is_starter:form.elements.is_starter.checked,
      active:fields.get("active")==="true"
    };
    const saveButton=form.querySelector('[type="submit"]');
    saveButton.disabled=true;
    let playerId=id;
    if(id){
      const {error}=await supabase.from("players").update(payload).eq("id",id);
      if(error){msg($("#player-message"),friendlyDbError(error),"error");saveButton.disabled=false;return;}
    }else{
      const {data,error}=await supabase.from("players").insert(payload).select("id").single();
      if(error){msg($("#player-message"),friendlyDbError(error),"error");saveButton.disabled=false;return;}
      playerId=data.id;
    }
    const {error:positionDeleteError}=await supabase.from("player_positions").delete().eq("player_id",playerId);
    if(positionDeleteError){msg($("#player-message"),friendlyDbError(positionDeleteError),"error");saveButton.disabled=false;return;}
    const {error:positionInsertError}=await supabase.from("player_positions").insert(
      positions.map(position=>({player_id:playerId,position}))
    );
    if(positionInsertError){msg($("#player-message"),friendlyDbError(positionInsertError),"error");saveButton.disabled=false;return;}
    if(photoFile){
      let photoUrl=null;
      try{
        photoUrl=await uploadProfileImage("players",playerId,photoFile);
        const {error}=await supabase.from("players").update({photo_url:photoUrl}).eq("id",playerId);
        if(error)throw error;
      }catch(error){
        let detail=imageUploadError(error);
        if(photoUrl){
          try{await deleteProfileImage("players",playerId,photoUrl);}
          catch(cleanupError){console.error("Unable to remove an unlinked player photo",cleanupError);detail+=` Le fichier temporaire n'a pas pu être supprimé : ${imageUploadError(cleanupError)}`;}
        }
        form.elements.id.value=playerId;
        saveButton.disabled=false;
        msg($("#player-message"),`Joueur enregistré, mais la photo n'a pas été sauvegardée : ${detail}`,"error");
        await loadAll();
        return;
      }
      if(previousPhotoUrl){
        try{await deleteProfileImage("players",playerId,previousPhotoUrl);}
        catch(error){
          form.elements.id.value=playerId;
          saveButton.disabled=false;
          msg($("#player-message"),`Photo mise à jour, mais l'ancienne image n'a pas pu être supprimée : ${imageUploadError(error)}`,"error");
          await loadAll();
          return;
        }
      }
    }else if(fields.get("remove_photo")==="true"&&id){
      const {error}=await supabase.from("players").update({photo_url:null}).eq("id",id);
      if(error){msg($("#player-message"),friendlyDbError(error),"error");saveButton.disabled=false;return;}
      if(previousPhotoUrl){
        try{await deleteProfileImage("players",playerId,previousPhotoUrl);}
        catch(error){
          saveButton.disabled=false;
          msg($("#player-message"),`Photo retirée du profil, mais l'ancien fichier n'a pas pu être supprimé : ${imageUploadError(error)}`,"error");
          await loadAll();
          return;
        }
      }
    }
    const returnTeamId=state.playerFormReturnTeamId,returnProfileId=state.playerFormReturnProfileId;
    if(!id)await sendNotificationCampaign("player_created",{player_id:playerId});
    $("#admin-player-search").value="";$("#admin-player-team-filter").value="";$("#admin-player-status-filter").value="";
    await loadAll();
    closePlayerModal();
    if(returnTeamId){showAdminPage("teams");renderTeamProfile(returnTeamId);}
    else if(returnProfileId){showAdminPage("players");renderPlayerProfile(returnProfileId);}
    else{showAdminPage("players");showPlayerDirectory();}
    toast("Joueur enregistré.");
  }
  async function createMatch(e){
    e?.preventDefault();
    if(matchCreateInProgress)return false;
    const form=e?.currentTarget||$("#match-form");
    if(!form.reportValidity())return false;
    const f=new FormData(form);
    const id=String(f.get("id")||"");
    const home=f.get("home_team"),away=f.get("away_team"),playedAt=f.get("played_at");
    if(!playedAt){msg($("#match-message"),"Indiquez la date du match.","error");return false;}
    if(!home||!away||home===away){msg($("#match-message"),"Choisissez deux équipes différentes.","error");return false;}
    const payload={played_at:playedAt,home_team_id:home,away_team_id:away,venue:f.get("venue")||null,summary:f.get("summary")||null};
    matchCreateInProgress=true;
    const buttons=[$("#wizard-next"),$("#save-match-draft")];
    buttons.forEach(button=>button.disabled=true);
    try{
      let matchId=id;
      if(id){
        const {data,error}=await supabase.from("matches").update(payload).eq("id",id).eq("status","draft").select("id").maybeSingle();
        if(error){msg($("#match-message"),friendlyDbError(error),"error");return false;}
        if(!data){msg($("#match-message"),"Ce brouillon n'existe plus ou a déjà été publié. Rechargez-le avant de continuer.","error");return false;}
      }else{
        const {data,error}=await supabase.from("matches").insert({...payload,status:"draft",created_by:state.user.id}).select("id").single();
        if(error){msg($("#match-message"),friendlyDbError(error),"error");return false;}
        matchId=data.id;
        form.elements.id.value=matchId;
      }
      if(!await saveMatchParticipants(matchId)){
        await loadAll();
        return false;
      }
      await loadAll();
      await openAdminMatch(matchId,false);
      setWizardStep(2);
      return true;
    }finally{
      matchCreateInProgress=false;
      buttons.forEach(button=>button.disabled=false);
    }
  }
  async function saveMatchParticipants(matchId){
    const form=$("#match-form"),teamIds=[form.elements.home_team.value,form.elements.away_team.value];
    const playerIds=[...new Set(state.selectedMatchParticipantIds)];
    const invalidPlayer=playerIds.find(playerId=>{
      const player=state.adminPlayers.find(item=>item.id===playerId);
      return !player||!teamIds.includes(player.team_id);
    });
    if(invalidPlayer){msg($("#match-message"),"Sélectionnez uniquement des joueurs appartenant aux deux équipes du match.","error");return false;}
    const {error:deleteError}=await supabase.from("match_participants").delete().eq("match_id",matchId);
    if(deleteError){msg($("#match-message"),friendlyDbError(deleteError),"error");return false;}
    if(playerIds.length){
      const {error}=await supabase.from("match_participants").insert(playerIds.map(playerId=>({match_id:matchId,player_id:playerId})));
      if(error){msg($("#match-message"),friendlyDbError(error),"error");return false;}
    }
    return true;
  }
  async function saveWizardScore(){
    if(!state.currentMatch)return false;
    const [home,away]=wizardScore(),matchId=state.currentMatch.id;
    if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0||home>99||away>99){
      msg($("#score-message"),"Le score doit être un nombre entier entre 0 et 99 pour chaque équipe.","error");
      return false;
    }
    const {data,error}=await supabase.from("matches").update({expected_home_score:home,expected_away_score:away}).eq("id",matchId).eq("status","draft").select("id").maybeSingle();
    if(error){msg($("#score-message"),friendlyDbError(error),"error");return false;}
    if(!data){msg($("#score-message"),"Ce brouillon n'est plus modifiable.","error");return false;}
    await loadAll();
    await openAdminMatch(matchId,false);
    setWizardStep(3);
    return true;
  }
  async function saveGoalDetails(){
    const match=state.currentMatch;if(!match)return false;
    const entries=$$("[data-goal-entry]",$("#goal-entry-list")),[homeCount,awayCount]=wizardScore();
    const reloadGoalStep=async errorMessage=>{
      await loadAll();
      await openAdminMatch(match.id,false);
      setWizardStep(3);
      msg($("#goal-message"),errorMessage,"error");
      return false;
    };
    const expected=homeCount+awayCount;
    if(entries.length!==expected){
      msg($("#goal-message"),"Le nombre de formulaires doit correspondre au score. Revenez à l'étape Score final.","error");
      return false;
    }
    const desired=entries.map(card=>{
      const scorerId=card.querySelector("[data-goal-scorer]").value;
      const scorer=state.adminPlayers.find(player=>player.id===scorerId);
      const goalType=card.querySelector("[data-goal-type]").value;
      const creditedTeamId=card.dataset.teamId;
      const matchTeams=[match.home_team_id,match.away_team_id];
      const scorerTeamId=goalType==="own_goal"?matchTeams.find(teamId=>teamId!==creditedTeamId):creditedTeamId;
      const assistEnabled=card.querySelector("[data-goal-assisted]").checked;
      const assistId=assistEnabled?card.querySelector("[data-goal-assist]").value:null;
      const assist=state.adminPlayers.find(player=>player.id===assistId);
      if(!scorer||scorer.team_id!==scorerTeamId)return {error:goalType==="own_goal"?"Choisissez un joueur de l'équipe adverse pour le but contre son camp.":"Choisissez un buteur appartenant à l'équipe affichée."};
      if(goalType==="own_goal"&&assistEnabled)return {error:"Un but contre son camp ne peut pas avoir de passe décisive."};
      if(assistEnabled&&(!assist||assist.team_id!==scorer.team_id||assist.id===scorer.id))return {error:"La passe doit être attribuée à un autre joueur de la même équipe."};
      return {card,scorerId,assistId,goalType,teamId:creditedTeamId};
    });
    const invalid=desired.find(item=>item.error);
    if(invalid){msg($("#goal-message"),invalid.error,"error");return false;}
    const deleteResult=await supabase.from("match_events").delete().eq("match_id",match.id).in("event_type",["goal","assist"]);
    if(deleteResult.error)return reloadGoalStep(friendlyDbError(deleteResult.error));
    for(const entry of desired){
      const {data:goal,error}=await supabase.from("match_events").insert({match_id:match.id,player_id:entry.scorerId,event_type:"goal",goal_type:entry.goalType}).select("id").single();
      if(error)return reloadGoalStep(friendlyDbError(error));
      if(entry.assistId){
        const {error}=await supabase.from("match_events").insert({match_id:match.id,player_id:entry.assistId,event_type:"assist",related_goal_id:goal.id});
        if(error)return reloadGoalStep(friendlyDbError(error));
      }
    }
    const matchId=match.id;
    await loadAll();
    await openAdminMatch(matchId,false);
    setWizardStep(4);
    return true;
  }
  async function deleteGoal(id){
    const match=state.currentMatch;if(!match)return;
    const goal=matchGoalEvents(match.id).find(event=>event.id===id);if(!goal)return;
    const players=new Map(state.adminPlayers.map(player=>[player.id,player]));
    const teamId=goalCreditedTeamId(goal,match,players);
    if(teamId!==match.home_team_id&&teamId!==match.away_team_id){msg($("#goal-message"),"Impossible de déterminer l'équipe créditée pour ce but.","error");return;}
    const currentScore=wizardScore(),teamIndex=teamId===match.home_team_id?0:1;
    const nextScore=Math.max(0,(Number.isInteger(currentScore[teamIndex])?currentScore[teamIndex]:0)-1);
    const {error}=await supabase.from("match_events").delete().eq("id",id);
    if(error){msg($("#goal-message"),friendlyDbError(error),"error");return;}
    const scoreUpdate=teamIndex===0?{expected_home_score:nextScore}:{expected_away_score:nextScore};
    const {error:scoreError}=await supabase.from("matches").update(scoreUpdate).eq("id",match.id).eq("status","draft");
    if(scoreError){msg($("#goal-message"),`Le but a été retiré, mais le score n'a pas été mis à jour : ${friendlyDbError(scoreError)}`,"error");return;}
    await loadAll();
    await openAdminMatch(match.id,false);
    setWizardStep(3);
  }
  async function deleteEvent(id){
    const matchId=state.currentMatch?.id;
    const {error}=await supabase.from("match_events").delete().eq("id",id);
    if(error){msg($("#goal-message"),friendlyDbError(error),"error");return;}
    await loadAll();if(matchId){await openAdminMatch(matchId,false);setWizardStep(3);}
  }
  async function saveMvp(){
    if(!state.currentMatch)return false;
    const id=$("#mvp-player").value||null;
    const participantIds=new Set(matchEvents(state.currentMatch.id,state.adminEvents).map(event=>event.player_id));
    if(id&&!participantIds.has(id)){msg($("#publish-message"),"L'Homme du match doit avoir une statistique enregistrée dans ce match.","error");return false;}
    const matchId=state.currentMatch.id;
    const {error}=await supabase.from("matches").update({mvp_player_id:id}).eq("id",matchId);
    if(error){msg($("#publish-message"),friendlyDbError(error),"error");return false;}
    state.currentMatch={...state.currentMatch,mvp_player_id:id};
    state.adminMatches=state.adminMatches.map(match=>match.id===matchId?{...match,mvp_player_id:id}:match);
    msg($("#publish-message"),"Choix de l'Homme du match enregistré.","success");
    return true;
  }
  async function advanceWizard(){
    if(state.wizardStep===1){
      await createMatch({currentTarget:$("#match-form"),preventDefault(){}});
      return;
    }
    if(state.wizardStep===2){await saveWizardScore();return;}
    if(state.wizardStep===3){await saveGoalDetails();return;}
    if(state.wizardStep===4&&await saveMvp()){
      setWizardStep(5);
      renderMatchReview();
    }
  }
  async function navigateWizardTo(target){
    if(target<=state.wizardStep){setWizardStep(target);return;}
    while(state.wizardStep<target){
      const previous=state.wizardStep;
      await advanceWizard();
      if(state.wizardStep===previous)return;
    }
  }
  async function saveMatchDraft(){
    const originalStep=state.wizardStep;
    let saved=false;
    if(originalStep===1){
      saved=await createMatch({currentTarget:$("#match-form"),preventDefault(){}});
      if(saved)setWizardStep(1);
    }else if(originalStep===2){
      saved=await saveWizardScore();
      if(saved)setWizardStep(2);
    }else if(originalStep===3){
      saved=await saveGoalDetails();
      if(saved)setWizardStep(3);
    }else if(originalStep===4){
      saved=await saveMvp();
    }else if(originalStep===5){
      saved=!!state.currentMatch;
    }
    if(saved&&state.currentMatch){
      toast("Brouillon enregistré. Nouveau match prêt.");
      resetMatchForm();
    }
  }
  async function publishMatch(){
    const match=state.currentMatch;
    if(!match)return;
    if(match.status!=="draft"){msg($("#publish-message"),"Seul un brouillon peut être publié.","error");return;}
    if(!match.played_at||match.home_team_id===match.away_team_id||!state.teams.some(t=>t.id===match.home_team_id)||!state.teams.some(t=>t.id===match.away_team_id)){
      msg($("#publish-message"),"Vérifiez la date et les deux équipes du match.","error");return;
    }
    const teamIds=[match.home_team_id,match.away_team_id];
    const invalidEvent=matchEvents(match.id,state.adminEvents).some(event=>{
      const player=state.adminPlayers.find(p=>p.id===event.player_id);
      return !player||!teamIds.includes(player.team_id);
    });
    if(invalidEvent){msg($("#publish-message"),"Corrigez les statistiques attribuées à un joueur hors des équipes du match.","error");return;}
    const [expectedHome,expectedAway]=wizardScore(),[actualHome,actualAway]=scoreFor(match,state.adminEvents);
    if(!Number.isInteger(expectedHome)||!Number.isInteger(expectedAway)||expectedHome!==actualHome||expectedAway!==actualAway){
      msg($("#review-message"),"Le nombre de buts enregistrés ne correspond pas au score final.","error");return;
    }
    if(matchGoalEvents(match.id).some(event=>!event.goal_type)){
      msg($("#review-message"),"Complétez le type de chaque but avant publication.","error");return;
    }
    const selectedMvp=$("#mvp-player").value;
    if(selectedMvp&&!matchEvents(match.id,state.adminEvents).some(event=>event.player_id===selectedMvp)){
      msg($("#publish-message"),"L'Homme du match doit être un participant enregistré.","error");return;
    }
    const {data,error}=await supabase.from("matches").update({status:"published",mvp_player_id:selectedMvp||null}).eq("id",match.id).eq("status","draft").select("id").maybeSingle();
    if(error){msg($("#review-message"),friendlyDbError(error),"error");return;}
    if(!data){msg($("#review-message"),"Le brouillon a changé depuis son chargement. Rechargez-le avant de continuer.","error");return;}
    const publishedMatch={...match,status:"published"};
    state.adminMatches=state.adminMatches.map(item=>item.id===match.id?publishedMatch:item);
    state.matches=[publishedMatch,...state.matches.filter(item=>item.id!==match.id)];
    state.events=[...state.events.filter(event=>event.match_id!==match.id),...matchEvents(match.id,state.adminEvents)];
    await loadAll();
    await sendNotificationCampaign("match_published",{match_id:match.id});
    const updated=state.adminMatches.find(item=>item.id===match.id)||publishedMatch;
    state.currentMatch=updated;
    renderWizardScoreboard();
    setWizardStep(5);
    showPublishSuccess(updated);
    msg($("#review-message"),"Match publié. Le lien peut être partagé.","success");
    toast("Match publié. Votre lien permanent est prêt.");
  }
  async function approveRequest(id,email){const {data,error}=await supabase.rpc("approve_admin_request",{request_id:id,requested_email:email});if(error)toast(error.message);else{toast("Demande approuvée. Pour créer le compte, envoyez une invitation si nécessaire.");await loadAccessRequests();}}
  async function setAdminStatus(id,approved){
    if(state.role!=="owner"||id===state.user?.id)return;
    if(!confirm(approved?"Réactiver cet administrateur ?":"Suspendre cet administrateur ?"))return;
    const {error}=await supabase.rpc("set_admin_account_status",{target_user_id:id,should_be_approved:approved});
    if(error){toast(friendlyDbError(error));return;}
    toast(approved?"Administrateur réactivé.":"Administrateur suspendu.");
    await loadAccessRequests();
  }
  async function deleteAdminAccount(id){
    if(state.role!=="owner"||id===state.user?.id)return;
    if(!confirm("Supprimer définitivement ce compte administrateur ? Cette action supprime aussi son compte d'authentification."))return;
    const {error}=await supabase.rpc("delete_admin_account",{target_user_id:id});
    if(error){toast(friendlyDbError(error));return;}
    toast("Compte administrateur supprimé.");
    await loadAccessRequests();
  }
  window.addEventListener("popstate",()=>{
    const params=new URLSearchParams(location.search),adminPage=params.get("admin"),matchId=params.get("match");
    if(state.user&&state.role&&adminPage){showAdminPage(adminPage,false);return;}
    setAdminLayout(false);
    if(matchId)openMatch(matchId,false);
    else if(params.has("team"))openTeam(params.get("team"),false);
    else if(params.has("player"))openPlayer(params.get("player"),false);
    else if(params.has("month"))renderMonthSummary(params.get("month"));
    else showView("home");
  });
  document.addEventListener("DOMContentLoaded",init);
})();