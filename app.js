/* Football Pisale — vanilla JS + Supabase */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const supabase = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const state = {teams:[],players:[],matches:[],events:[],adminPlayers:[],adminMatches:[],adminEvents:[],currentMatch:null,currentTeamId:null,currentPlayerId:null,playerFormTeamId:null,user:null,role:null,wizardStep:1};
  let loginInProgress=false;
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
  const pointsFor = p => p.goals*2 + p.assists*1.5;
  const teamIconNames=["shield","trophy","flag","goal","zap","star","award","circle-dot"];
  const teamIconPaths={
    shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    trophy:'<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2"/><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2"/><path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"/>',
    flag:'<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>',
    goal:'<path d="M12 13V2l8 4-8 4"/><path d="M20.561 10.222a9 9 0 1 1-12.55-5.29"/><path d="M8.002 9.997a5 5 0 1 0 8.9 2.02"/>',
    zap:'<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z"/>',
    star:'<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/>',
    award:'<path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526"/><circle cx="12" cy="8" r="6"/>',
    "circle-dot":'<circle cx="12" cy="12" r="1"/><circle cx="12" cy="12" r="10"/>'
  };
  const teamPalette=["#087a48","#225fc7","#c24338","#a45c13","#673ab7","#007c91","#a12d67","#526b23"];
  const safeImageUrl=value=>{
    if(!value)return "";
    try{
      const url=new URL(value,location.origin);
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
    const index=state.teams.slice().sort((a,b)=>a.id.localeCompare(b.id)).findIndex(item=>item.id===id);
    let hash=0;
    for(const char of String(id||team?.name||""))hash=(hash*31+char.charCodeAt(0))>>>0;
    const identityIndex=index>=0?index:hash;
    const icon=teamIconNames[identityIndex%teamIconNames.length];
    const color=teamPalette[Math.floor(identityIndex/teamIconNames.length)%teamPalette.length];
    return {team,icon,color,index};
  }
  function teamBadgeMarkup(id,sizeClass=""){
    const {team,icon,color}=teamIdentity(id);
    const logo=imageMarkup(team?.logo_url,`${team?.name||"Équipe"} logo`,"team-badge-logo");
    const fallback=`<svg class="team-badge-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${teamIconPaths[icon]}</svg>`;
    const symbol=`${fallback}${logo}`;
    return `<span class="team-badge ${esc(sizeClass)}" style="--team-accent:${color}" aria-label="${esc(team?.name||"Équipe")}">${symbol}</span>`;
  }
  function playerAvatarMarkup(player,sizeClass=""){
    const fallback=`<span class="player-avatar-fallback">${esc(initials(player?.name))}</span>`;
    return `<span class="player-avatar ${esc(sizeClass)}">${imageWithFallback(player?.photo_url,`${player?.name||"Joueur"} photo`,"player-avatar-photo",fallback)}</span>`;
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
  function playerMatchStats(playerId,matches=state.matches,events=state.events){
    return matches.filter(match=>match.status==="published"&&(match.mvp_player_id===playerId||events.some(event=>event.match_id===match.id&&event.player_id===playerId))).map(match=>{
      const playerEvents=events.filter(event=>event.match_id===match.id&&event.player_id===playerId);
      const goals=playerEvents.filter(event=>event.event_type==="goal").length;
      const assists=playerEvents.filter(event=>event.event_type==="assist").length;
      return {match,goals,assists,points:goals*2+assists*1.5,isMvp:match.mvp_player_id===playerId};
    });
  }
  function imageUploadError(error){
    if(error?.message?.includes("Bucket not found"))return "Appliquez la migration supabase/migrations/20261209160000_team_player_profiles.sql pour activer le téléversement des images.";
    return error?.message||"Le téléversement de l'image a échoué.";
  }
  async function uploadProfileImage(kind,id,file){
    if(!file)return null;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024){
      throw new Error("Choisissez une image PNG, JPG ou WebP de 5 Mo maximum.");
    }
    const extension=file.type==="image/jpeg"?"jpg":file.type.split("/")[1];
    const path=`${kind}/${id}/${Date.now()}.${extension}`;
    const {error}=await supabase.storage.from("football-media").upload(path,file,{cacheControl:"3600",contentType:file.type,upsert:true});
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
    if(error?.message?.includes("POTM participant")) return "Le Joueur du match doit avoir au moins une statistique dans ce match.";
    if(error?.message?.includes("published match")) return "Seul un brouillon valide peut être publié.";
    if(error?.message?.includes("player with match history")) return "Un joueur ayant un historique de match ne peut pas changer d'équipe.";
    if(/expected_home_score|expected_away_score|goal_type|related_goal_id/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261209143000_guided_match_workflow.sql dans Supabase SQL Editor, puis réessayez.";
    if(/(logo_url|photo_url|position)/i.test(error?.message||"")&&/does not exist/i.test(error?.message||"")) return "Appliquez la migration supabase/migrations/20261209160000_team_player_profiles.sql dans Supabase SQL Editor, puis réessayez.";
    return error?.message||"Une erreur est survenue. Réessayez.";
  };

  function showView(name){
    $$(".view").forEach(v=>v.classList.remove("active"));
    const view=$(`#${name}-view`); if(view) view.classList.add("active");
    const navView=name==="team-detail"?"teams":name==="player-detail"?"players":name==="match-detail"?"matches":name;
    $$(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.view===navView));
    $(".main-nav").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function navigatePublicView(name){
    showView(name);
    const params=new URLSearchParams(location.search);
    if(["admin","match","team","player"].some(key=>params.has(key)))setPublicRoute();
    const titles={home:"Football Pisale | CLEETEAM vs CHATEAM",matches:"Matchs publiés | Football Pisale",teams:"Équipes | Football Pisale",players:"Joueurs | Football Pisale",rankings:"Classement des joueurs | Football Pisale"};
    document.title=titles[name]||titles.home;
    $('meta[name="description"]').content="Résultats, joueurs et statistiques des matchs amicaux Football Pisale.";
  }
  async function loadAll(){
    if(!supabase){ renderSetupNotice(); return false; }
    const [t,p,m] = await Promise.all([
      supabase.from("teams").select("*").order("name"),
      supabase.from("players").select("*, teams(name)").order("name"),
      supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name)").eq("status","published").order("played_at",{ascending:false})
    ]);
    if(t.error||p.error||m.error){ console.error(t.error,p.error,m.error); toast("Impossible de charger les données. Vérifiez le SQL et les politiques RLS."); return false; }
    state.teams=t.data||[]; state.players=p.data||[]; state.matches=m.data||[];
    const publishedIds=state.matches.map(match=>match.id);
    if(publishedIds.length){
      const {data,error}=await supabase.from("match_events").select("*").in("match_id",publishedIds).order("created_at",{ascending:true});
      if(error){console.error(error);toast("Impossible de charger les statistiques publiées.");return false;}
      state.events=data||[];
    }else state.events=[];
    if(state.user&&state.role){
      const [adminMatches,adminEvents,adminPlayers]=await Promise.all([
        supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name)").order("played_at",{ascending:false}),
        supabase.from("match_events").select("*").order("created_at",{ascending:true}),
        supabase.from("players").select("*, teams(name)").order("name")
      ]);
      if(adminMatches.error||adminEvents.error||adminPlayers.error){
        console.error(adminMatches.error,adminEvents.error,adminPlayers.error);
        toast("Impossible de charger les données d'administration.");
        return false;
      }
      state.adminMatches=adminMatches.data||[];
      state.adminEvents=adminEvents.data||[];
      state.adminPlayers=adminPlayers.data||[];
    }else{
      state.adminMatches=[];
      state.adminEvents=[];
      state.adminPlayers=[];
    }
    renderPublic();
    if(state.user&&state.role) renderAdminData();
    return true;
  }
  function renderSetupNotice(){
    $("#recent-matches").innerHTML='<div class="empty-state">Configurez Supabase dans <strong>config.js</strong>, puis exécutez <strong>supabase/schema.sql</strong>.</div>';
    $("#all-matches").innerHTML='<div class="empty-state">Les matchs apparaîtront ici après la configuration de Supabase.</div>';
    $("#featured-match").innerHTML='<div class="hero-score-card"><span class="score-card-top">RÉSULTAT RÉCENT</span><div class="empty-state">Configuration Supabase requise.</div></div>';
    $("#all-teams").innerHTML='<div class="empty-state">Les équipes apparaîtront ici.</div>';
    $("#home-teams").innerHTML='<div class="empty-state">Configuration Supabase requise.</div>';
    $("#all-players").innerHTML='<div class="empty-state">Les joueurs apparaîtront ici.</div>';
    $("#top-players").innerHTML='<div class="empty-state">Aucune statistique disponible.</div>';
    $("#ranking-body").innerHTML='<tr><td colspan="6" class="empty-state">Configuration Supabase requise.</td></tr>';
    ["stat-matches","stat-goals","stat-assists","stat-players"].forEach(id=>$("#"+id).textContent="—");
  }
  function aggregate(){
    const stats=state.players.map(p=>({id:p.id,name:p.name,team:p.teams?.name||teamName(p.team_id),goals:0,assists:0,mvp:0}));
    const map=new Map(stats.map(p=>[p.id,p]));
    state.events.forEach(e=>{const p=map.get(e.player_id); if(p) p[e.event_type==="goal"?"goals":"assists"]++;});
    state.matches.forEach(m=>{const p=map.get(m.mvp_player_id); if(p) p.mvp++;});
    return stats.sort((a,b)=>pointsFor(b)-pointsFor(a)||b.mvp-a.mvp||a.name.localeCompare(b.name));
  }
  function matchEvents(matchId,events=state.events){return events.filter(e=>e.match_id===matchId);}
  function scoreFor(match,events=state.events){const ev=matchEvents(match.id,events),players=new Map([...state.players,...state.adminPlayers].map(p=>[p.id,p]));return [ev.filter(e=>e.event_type==="goal"&&players.get(e.player_id)?.team_id===match.home_team_id).length,ev.filter(e=>e.event_type==="goal"&&players.get(e.player_id)?.team_id===match.away_team_id).length];}
  const goalTypes=[["open_play","Jeu ouvert"],["penalty","Penalty"],["free_kick","Coup franc"],["corner","Corner"]];
  const goalTypeLabel=type=>goalTypes.find(([value])=>value===type)?.[1]||"Type non renseigné";
  const wizardScore=()=>[$("#score-home").value===""?NaN:Number($("#score-home").value),$("#score-away").value===""?NaN:Number($("#score-away").value)];
  const matchGoalEvents=(matchId,events=state.adminEvents)=>matchEvents(matchId,events).filter(event=>event.event_type==="goal");
  const assistsForGoal=(goal,events=state.adminEvents)=>events.find(event=>event.event_type==="assist"&&event.related_goal_id===goal.id);
  const initials=name=>String(name||"FP").trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();
  function teamLinkMarkup(id){return `<a class="match-team-link" href="?team=${encodeURIComponent(id)}" data-team="${esc(id)}">${teamBadgeMarkup(id)}<strong>${esc(teamName(id))}</strong></a>`;}
  function matchUrl(id){const url=new URL(location.pathname,location.origin);url.searchParams.set("match",id);return url.toString();}
  function setPublicRoute(key="",id="",push=true){
    const url=new URL(location.href);
    ["admin","match","team","player"].forEach(param=>url.searchParams.delete(param));
    if(key)url.searchParams.set(key,id);
    url.hash="";
    if(push)history.pushState({publicRoute:key},"",url);
    else history.replaceState({publicRoute:key},"",url);
  }
  function matchMarkup(match,featured=false){
    const [home,away]=scoreFor(match);
    const result=home===away?"Match nul":home>away?`${teamName(match.home_team_id)} vainqueur`:`${teamName(match.away_team_id)} vainqueur`;
    return `<article class="match-card${featured?" featured-match-card":""}"><div class="match-card-meta"><span class="match-status-pill">TERMINÉ</span><span>${dateLabel(match.played_at)}${match.venue?` · ${esc(match.venue)}`:""}</span></div><div class="match-scoreboard">${teamLinkMarkup(match.home_team_id)}<div class="score-display"><strong>${home}<i>–</i>${away}</strong><small>${esc(result)}</small></div>${teamLinkMarkup(match.away_team_id)}</div><div class="match-card-footer"><span>${match.mvp?.name?`🏆 Joueur du match : ${esc(match.mvp.name)}`:"Match amical"}</span><a class="match-detail-link" href="?match=${encodeURIComponent(match.id)}" data-match="${esc(match.id)}">Fiche du match <span aria-hidden="true">→</span></a></div></article>`;
  }
  function publicTeamCard(team){
    const roster=state.players.filter(player=>player.active&&player.team_id===team.id);
    const record=teamRecord(team.id);
    return `<article class="public-team-card"><button class="team-card-main" data-team="${esc(team.id)}">${teamBadgeMarkup(team.id,"team-badge-large")}<span><strong>${esc(team.name)}</strong><small>${esc(team.short_name||"Équipe")}</small></span><span class="team-card-arrow" aria-hidden="true">↗</span></button><div class="team-card-stats"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${record.matches}</strong> matchs</span><span><strong>${record.wins}V · ${record.draws}N · ${record.losses}D</strong></span></div></article>`;
  }
  function renderPlayerDirectory(){
    const search=$("#public-player-search").value.trim().toLocaleLowerCase("fr");
    const teamFilter=$("#public-player-team-filter")?.value||"";
    const stats=aggregate();
    const visible=state.players.filter(player=>player.active&&(!teamFilter||player.team_id===teamFilter)&&(!search||player.name.toLocaleLowerCase("fr").includes(search)||teamName(player.team_id).toLocaleLowerCase("fr").includes(search)));
    $("#all-players").innerHTML=visible.length?visible.map(player=>{
      const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0,mvp:0};
      return `<button class="player-card public-player-card" data-player="${esc(player.id)}">${playerAvatarMarkup(player)}<span class="player-card-copy"><strong>${esc(player.name)}</strong><small>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""}</small></span><span class="player-card-points"><strong>${pointsFor(performance)}</strong><small>PTS</small></span><span class="player-card-record">${performance.goals} buts <span>${performance.assists} passes</span></span></button>`;
    }).join(""):'<div class="empty-state">Aucun joueur ne correspond à cette recherche.</div>';
  }
  function renderPublic(){
    const stats=aggregate(), goals=stats.reduce((n,p)=>n+p.goals,0), assists=stats.reduce((n,p)=>n+p.assists,0);
    $("#stat-matches").textContent=state.matches.length; $("#stat-goals").textContent=goals; $("#stat-assists").textContent=assists; $("#stat-players").textContent=state.players.length;
    $("#last-updated").textContent="Mis à jour : "+new Date().toLocaleDateString("fr-FR");
    $("#featured-match").innerHTML=state.matches.length?matchMarkup(state.matches[0],true):'<div class="hero-score-card"><span class="score-card-top">RÉSULTAT RÉCENT</span><div class="empty-state">Les résultats apparaîtront ici après le premier match publié.</div></div>';
    $("#recent-matches").innerHTML=state.matches.length?state.matches.slice(0,3).map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#all-matches").innerHTML=state.matches.length?state.matches.map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#top-players").innerHTML=stats.length?stats.slice(0,5).map((p,i)=>`<div class="leader-row"><span class="rank-number">${i+1}</span><span class="leader-name">${esc(p.name)}<small>${teamBadgeMarkup(state.players.find(player=>player.id===p.id)?.team_id,"team-badge-small")} ${esc(p.team)} · ${p.goals} buts · ${p.assists} passes</small></span><strong class="leader-score">${pointsFor(p)}</strong></div>`).join(""):'<div class="empty-state">Ajoutez les joueurs et les statistiques pour commencer.</div>';
    $("#home-teams").innerHTML=state.teams.slice(0,3).map(publicTeamCard).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    $("#all-teams").innerHTML=state.teams.map(publicTeamCard).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    const teamFilter=$("#public-player-team-filter");
    if(teamFilter){
      const selected=teamFilter.value;
      teamFilter.innerHTML='<option value="">Toutes les équipes</option>'+state.teams.map(team=>`<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("");
      teamFilter.value=state.teams.some(team=>team.id===selected)?selected:"";
    }
    renderPlayerDirectory();
    $("#ranking-body").innerHTML=stats.length?stats.map((p,i)=>`<tr><td>${i+1}</td><td><strong>${esc(p.name)}</strong>${p.mvp?` <small>${p.mvp} POTM</small>`:""}</td><td>${teamBadgeMarkup(state.players.find(player=>player.id===p.id)?.team_id,"team-badge-small")} ${esc(p.team)}</td><td>${p.goals}</td><td>${p.assists}</td><td><strong>${pointsFor(p).toFixed(1).replace(/\.0$/,"")}</strong></td></tr>`).join(""):'<tr><td colspan="6" class="empty-state">Aucune statistique disponible.</td></tr>';
  }
  function openMatch(id,pushHistory=true){
    const match=state.matches.find(item=>item.id===id);
    if(!match){
      $("#match-detail").innerHTML='<article class="public-detail-card"><span class="eyebrow">MATCH INTROUVABLE</span><h2>Ce match n&apos;est pas disponible</h2><p>Le lien peut être invalide ou le match n&apos;est pas publié.</p></article>';
      showView("match-detail");
      document.title="Match indisponible | Football Pisale";
      if(pushHistory)setPublicRoute("match",id);
      return;
    }
    const [home,away]=scoreFor(match),events=matchEvents(id);
    const goals=events.filter(event=>event.event_type==="goal"),assists=events.filter(event=>event.event_type==="assist");
    const outcome=home===away?"Match nul":home>away?`${teamName(match.home_team_id)} remporte le match`:`${teamName(match.away_team_id)} remporte le match`;
    const shareUrl=matchUrl(match.id);
    const whatsappUrl=`https://wa.me/?text=${encodeURIComponent(`${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)} · ${shareUrl}`)}`;
    const renderEvent=event=>{
      const assist=event.event_type==="goal"?assistsForGoal(event,events):null;
      const eventPlayer=state.players.find(player=>player.id===event.player_id)||state.adminPlayers.find(player=>player.id===event.player_id);
      const detail=event.event_type==="goal"?`But · ${esc(goalTypeLabel(event.goal_type))}${assist?` · Passe : ${esc(playerName(assist.player_id))}`:""}`:"Passe décisive";
      return `<div class="match-event-row"><span class="match-event-icon">${event.event_type==="goal"?"⚽":"🎯"}</span><span><button class="inline-profile-link" data-player="${esc(event.player_id)}">${esc(playerName(event.player_id))}</button><small>${detail} · ${teamBadgeMarkup(eventPlayer?.team_id,"team-badge-small")} ${esc(teamName(eventPlayer?.team_id))}</small></span><strong>${event.event_type==="goal"?"+2 pts":"+1,5 pts"}</strong></div>`;
    };
    const visibleEvents=events.filter(event=>event.event_type==="goal"||!event.related_goal_id);
    $("#match-detail").innerHTML=`<article class="public-detail-card match-detail-public"><div class="match-detail-heading"><div><span class="eyebrow">RÉSULTAT FINAL</span><p>${dateLabel(match.played_at)}${match.venue?` · ${esc(match.venue)}`:""}</p></div><span class="match-status-pill">${home===away?"NUL":"TERMINÉ"}</span></div><div class="match-detail-scoreboard">${teamLinkMarkup(match.home_team_id)}<div class="match-detail-score"><strong>${home}<i>–</i>${away}</strong><span>${esc(outcome)}</span></div>${teamLinkMarkup(match.away_team_id)}</div>${match.summary?`<p class="match-summary">${esc(match.summary)}</p>`:""}${match.mvp?.name?`<div class="detail-mvp"><span>🏆</span><div><small>JOUEUR DU MATCH</small><button class="inline-profile-link" data-player="${esc(match.mvp_player_id)}">${esc(match.mvp.name)}</button></div></div>`:""}<section class="match-detail-events"><div class="panel-heading"><div><span class="eyebrow">FAITS DE MATCH</span><h3>Événements</h3></div><span class="event-count">${goals.length} buts · ${assists.length} passes</span></div>${visibleEvents.length?visibleEvents.map(renderEvent).join(""):'<div class="empty-state">Aucun événement détaillé pour ce match.</div>'}</section><div class="match-detail-share"><span><strong>Partager le résultat</strong><small>Le lien reste associé à ce match.</small></span><a class="btn btn-whatsapp" href="${whatsappUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a><button class="btn btn-outline" data-copy-match="${esc(match.id)}">Copier le lien</button></div></article>`;
    showView("match-detail");
    document.title=`${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)} | Football Pisale`;
    $('meta[name="description"]').content=`${dateLabel(match.played_at)} : ${teamName(match.home_team_id)} ${home}–${away} ${teamName(match.away_team_id)}. ${outcome}.`;
    if(pushHistory)setPublicRoute("match",id);
  }
  function showPublicLoadError(route){
    const destinations={
      match:{container:"#match-detail",view:"match-detail",title:"Match indisponible | Football Pisale"},
      team:{container:"#team-detail",view:"team-detail",title:"Équipe indisponible | Football Pisale"},
      player:{container:"#player-detail",view:"player-detail",title:"Joueur indisponible | Football Pisale"}
    };
    const destination=destinations[route];
    if(!destination)return;
    $(destination.container).innerHTML='<article class="public-detail-card"><span class="eyebrow">CONNEXION INDISPONIBLE</span><h2>Impossible de charger ces informations</h2><p>Vérifiez votre connexion Internet puis rechargez cette page.</p></article>';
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
    $("#team-detail").innerHTML=`<article class="team-profile-card"><header class="team-profile-hero">${teamBadgeMarkup(id,"team-badge-xl")}<div><span class="eyebrow">ÉQUIPE</span><h1>${esc(team.name)}</h1><p>${esc(team.short_name||"Football Pisale")}</p></div></header><div class="team-profile-stats"><article><strong>${roster.length}</strong><span>Joueurs actifs</span></article><article><strong>${record.matches}</strong><span>Matchs joués</span></article><article><strong>${record.wins}</strong><span>Victoires</span></article><article><strong>${record.draws}</strong><span>Nuls</span></article><article><strong>${record.losses}</strong><span>Défaites</span></article><article><strong>${record.goalsFor}</strong><span>Buts marqués</span></article><article><strong>${record.goalsAgainst}</strong><span>Buts encaissés</span></article></div><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">L'EFFECTIF</span><h2>Joueurs</h2></div></div><div class="players-grid">${roster.length?roster.map(player=>{const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0};return `<button class="player-card public-player-card" data-player="${esc(player.id)}">${playerAvatarMarkup(player)}<span class="player-card-copy"><strong>${esc(player.name)}</strong><small>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(team.name)}${player.position?` · ${esc(player.position)}`:""}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""}</small></span><span class="player-card-points"><strong>${pointsFor(performance)}</strong><small>PTS</small></span><span class="player-card-record">${performance.goals} buts · ${performance.assists} passes</span></button>`;}).join(""):'<div class="empty-state">Aucun joueur actif dans cette équipe.</div>'}</div></section><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">RÉSULTATS</span><h2>Matchs de l'équipe</h2></div></div><div class="public-match-grid">${matchRows||'<div class="empty-state">Aucun match publié.</div>'}</div></section></article>`;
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
      return `<article class="player-match-row"><span>${dateLabel(match.played_at)}</span><strong>${esc(teamName(match.home_team_id))} ${home}–${away} ${esc(teamName(match.away_team_id))}</strong><small>${goals} buts · ${assists} passes · ${points} pts${isMvp?" · Joueur du match":""}</small><a class="text-btn" href="?match=${encodeURIComponent(match.id)}" data-match="${esc(match.id)}">Voir →</a></article>`;
    }).join("");
    $("#player-detail").innerHTML=`<article class="player-profile-card"><header class="player-profile-hero">${playerAvatarMarkup(player,"player-avatar-xl")}<div><span class="eyebrow">PROFIL JOUEUR</span><h1>${esc(player.name)}</h1><a class="player-team-link" href="?team=${encodeURIComponent(player.team_id)}" data-team="${esc(player.team_id)}">${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}</a>${player.position?`<span class="player-position">${esc(player.position)}</span>`:""}${player.number!==null&&player.number!==undefined?`<span class="player-number">N° ${player.number}</span>`:""}</div></header><div class="team-profile-stats player-profile-stats"><article><strong>${appearances.length}</strong><span>Matchs répertoriés</span></article><article><strong>${performance.goals}</strong><span>Buts</span></article><article><strong>${performance.assists}</strong><span>Passes décisives</span></article><article><strong>${pointsFor(performance)}</strong><span>Points</span></article><article><strong>${performance.mvp}</strong><span>Joueur du match</span></article></div>${performance.mvp?`<div class="player-honors"><span aria-hidden="true">★</span> Joueur du match · ${performance.mvp} fois</div>`:""}<section class="profile-section"><div class="section-heading"><div><span class="eyebrow">PARCOURS</span><h2>Historique des matchs</h2></div></div><div class="player-match-history">${matchRows||'<div class="empty-state">Aucune statistique publiée pour ce joueur.</div>'}</div><p class="table-note">Les apparitions sont comptées lorsqu'un but, une passe décisive ou un titre de joueur du match est enregistré. La présence sans événement n'est pas stockée.</p></section></article>`;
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
  const adminPageTitles={dashboard:"Tableau de bord",teams:"Équipes",players:"Joueurs",history:"Historique des matchs",record:"Enregistrer un match",access:"Gestion des accès"};
  function setAdminLayout(enabled){
    $("#admin-app").classList.toggle("hidden",!enabled);
    $(".site-header").classList.toggle("hidden",enabled);
    $(".container").classList.toggle("hidden",enabled);
    $(".site-footer").classList.toggle("hidden",enabled);
  }
  function showAdminPage(name,updateHistory=true){
    if(!state.user||!state.role)return;
    if(!adminPageTitles[name]||(name==="access"&&state.role!=="owner"))name="dashboard";
    setAdminLayout(true);
    $$(".admin-page").forEach(page=>page.classList.toggle("hidden",page.id!==`admin-page-${name}`));
    $$("[data-admin-page]").forEach(button=>button.classList.toggle("active",button.dataset.adminPage===name));
    $("#admin-page-title").textContent=adminPageTitles[name];
    $("#admin-sidebar").classList.remove("open");
    $("#admin-sidebar-backdrop").classList.add("hidden");
    if(updateHistory){
      const url=new URL(location.href);
      ["match","team","player"].forEach(param=>url.searchParams.delete(param));
      url.searchParams.set("admin",name);
      history.pushState({adminPage:name},"",url);
    }
    if(name==="history")renderAdminMatchHistory();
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
    if(url.searchParams.get("admin")!==page||["match","team","player"].some(param=>url.searchParams.has(param))){
      ["match","team","player"].forEach(param=>url.searchParams.delete(param));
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
      state.currentMatch=null;
      state.currentTeamId=null;
      state.currentPlayerId=null;
      state.playerFormTeamId=null;
      ["admin-stat-matches","admin-stat-teams","admin-stat-players","admin-stat-goals"].forEach(id=>$("#"+id).textContent="—");
      ["admin-recent-matches","admin-top-performers","admin-activity-list","admin-draft-list","admin-team-directory","admin-player-list","admin-match-history-list","access-requests","admin-user-list","current-events","admin-history-detail","admin-team-profile","admin-player-profile"].forEach(id=>$("#"+id).innerHTML="");
      $("#admin-team-profile").classList.add("hidden");
      $("#admin-team-directory").classList.remove("hidden");
      $("#admin-player-profile").classList.add("hidden");
      $("#admin-player-directory").classList.remove("hidden");
      $("#admin-history-detail").classList.add("hidden");
      $("#admin-history-directory").classList.remove("hidden");
      $("#mvp-player").innerHTML='<option value="">Aucun joueur sélectionné</option>';
      $("#mvp-suggestion").textContent="";
      ["team-form","player-admin-form"].forEach(id=>$("#"+id).reset());
      $("#player-admin-form select[name=team_id]").disabled=false;
      resetMatchForm();
      $("#team-form").classList.add("hidden");
      $("#player-admin-form").classList.add("hidden");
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
    return `<div class="admin-record"><span><strong class="admin-record-teams">${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))} <small>vs</small> ${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</strong><small>${dateLabel(match.played_at)} · ${match.venue?esc(match.venue)+" · ":""}${match.adminStatus||status}</small></span><strong class="admin-record-score">${adminMatchScore(match)}</strong><button class="btn btn-outline btn-small" ${action}="${esc(match.id)}">${actionLabel}</button></div>`;
  }
  async function renderAdminData(){
    const publishedMatches=state.adminMatches.filter(match=>match.status==="published");
    const goals=state.adminEvents.filter(event=>event.event_type==="goal"&&publishedMatches.some(match=>match.id===event.match_id)).length;
    $("#admin-stat-matches").textContent=publishedMatches.length;
    $("#admin-stat-teams").textContent=state.teams.length;
    $("#admin-stat-players").textContent=state.adminPlayers.filter(player=>player.active).length;
    $("#admin-stat-goals").textContent=goals;
    const recent=state.adminMatches.slice(0,5);
    $("#admin-recent-matches").innerHTML=recent.length?recent.map(match=>matchRecordMarkup(match,"Détails")).join(""):'<div class="empty-state">Aucun match enregistré pour le moment.</div>';
    $("#admin-activity-list").innerHTML=recent.length?recent.map(match=>{
      const row={...match,adminStatus:match.status==="published"?"Résultat publié":"Brouillon en cours"};
      return `<div class="admin-record"><span><strong>${esc(teamName(match.home_team_id))} vs ${esc(teamName(match.away_team_id))}</strong><small>${row.adminStatus} · ${dateLabel(match.played_at)}</small></span><span class="activity-dot ${match.status==="published"?"published":""}"></span></div>`;
    }).join(""):'<div class="empty-state">Aucune activité enregistrée.</div>';
    const rankings=aggregate(),maxScore=Math.max(1,...rankings.map(pointsFor));
    $("#admin-top-performers").innerHTML=rankings.length?rankings.slice(0,5).map((player,index)=>`<div class="admin-chart-row"><span class="admin-chart-rank">${index+1}</span><span class="admin-chart-name">${esc(player.name)}<small>${teamBadgeMarkup(state.adminPlayers.find(item=>item.id===player.id)?.team_id,"team-badge-small")} ${esc(player.team)}</small><i style="width:${Math.max(4,Math.round(pointsFor(player)/maxScore*100))}%"></i></span><strong>${pointsFor(player).toFixed(1).replace(/\.0$/,"")}</strong></div>`).join(""):'<div class="empty-state">Aucune statistique publiée pour le moment.</div>';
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
    setSelectOptions($('#player-admin-form select[name="team_id"]'),options);
    setSelectOptions($("#admin-player-team-filter"),'<option value="">Toutes les équipes</option>'+options);
    setSelectOptions($("#admin-match-team-filter"),'<option value="">Toutes les équipes</option>'+options);
  }
  function setSelectOptions(select,options){
    const previous=select.value;
    select.innerHTML=options;
    if([...select.options].some(option=>option.value===previous))select.value=previous;
  }
  function renderSelectedTeamBadge(select,side){
    const host=$(`[data-team-select-badge="${side}"]`);
    if(host)host.innerHTML=select.value?teamBadgeMarkup(select.value,"team-badge-small"):"";
  }
  function renderAdminTeams(){
    $("#admin-team-directory").innerHTML=state.teams.length?state.teams.map(team=>{
      const roster=state.adminPlayers.filter(player=>player.team_id===team.id);
      const record=teamRecord(team.id,state.adminMatches,state.adminEvents);
      return `<article class="admin-team-card">${teamBadgeMarkup(team.id,"team-badge-large")}<div><h2>${esc(team.name)}</h2><p>${esc(team.short_name||"Équipe")}</p></div><div class="admin-team-meta"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${record.matches}</strong> matchs · ${record.wins}V ${record.draws}N ${record.losses}D</span></div><div class="admin-team-actions"><button class="btn btn-outline btn-small" data-open-team="${esc(team.id)}">Voir l'équipe</button><button class="text-btn" data-edit-team="${esc(team.id)}">Modifier</button></div></article>`;
    }).join(""):'<div class="empty-state">Aucune équipe enregistrée.</div>';
    if(state.currentTeamId&&$("#admin-team-profile")&&!$("#admin-team-profile").classList.contains("hidden"))renderTeamProfile(state.currentTeamId);
  }
  function renderTeamProfile(id){
    const team=state.teams.find(item=>item.id===id);if(!team)return;
    state.currentTeamId=id;
    const profile=$("#admin-team-profile"),directory=$("#admin-team-directory");
    const roster=state.adminPlayers.filter(player=>player.team_id===id);
    const matches=state.adminMatches.filter(match=>match.home_team_id===id||match.away_team_id===id);
    const publishedMatches=matches.filter(match=>match.status==="published");
    const record=teamRecord(id,state.adminMatches,state.adminEvents);
    profile.innerHTML=`<div class="admin-card-heading"><div class="admin-team-profile-heading">${teamBadgeMarkup(id,"team-badge-large")}<span><span class="eyebrow">FICHE ÉQUIPE</span><h2>${esc(team.name)}</h2><p>${esc(team.short_name||"")}</p></span></div><div class="admin-form-actions"><button class="btn btn-primary btn-small" data-add-player-to-team="${esc(team.id)}">Ajouter un joueur</button><button class="btn btn-outline btn-small" data-edit-team="${esc(team.id)}">Modifier</button><button class="icon-btn" data-back-team-list aria-label="Retour aux équipes">×</button></div></div><div class="admin-inline-stats"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${record.matches}</strong> matchs joués</span><span><strong>${record.wins}</strong> victoires</span><span><strong>${record.draws}</strong> nuls</span><span><strong>${record.losses}</strong> défaites</span><span><strong>${record.goalsFor}</strong> buts marqués</span><span><strong>${record.goalsAgainst}</strong> encaissés</span></div><div class="admin-profile-columns"><section><h3>Effectif</h3>${roster.length?roster.map(player=>`<div class="admin-record"><span class="admin-player-record">${playerAvatarMarkup(player,"player-avatar-small")}<span><strong>${esc(player.name)}</strong><small>${player.active?"Actif":"Inactif"}${player.position?` · ${esc(player.position)}`:""}${player.number!==null&&player.number!==undefined?" · #"+player.number:""}</small></span></span><button class="text-btn" data-open-player="${esc(player.id)}">Profil →</button></div>`).join(""):'<div class="empty-state">Aucun joueur dans cette équipe.</div>'}</section><section><h3>Matchs publiés</h3>${publishedMatches.length?publishedMatches.slice(0,8).map(match=>matchRecordMarkup(match,"Détails")).join(""):'<div class="empty-state">Aucun match publié.</div>'}</section></div>`;
    directory.classList.add("hidden");profile.classList.remove("hidden");
  }
  function renderAdminPlayers(){
    const search=$("#admin-player-search").value.trim().toLocaleLowerCase("fr");
    const teamFilter=$("#admin-player-team-filter").value;
    const statusFilter=$("#admin-player-status-filter").value;
    const players=state.adminPlayers.filter(player=>(!search||player.name.toLocaleLowerCase("fr").includes(search))&&(!teamFilter||player.team_id===teamFilter)&&(!statusFilter||(statusFilter==="active")===!!player.active));
    $("#admin-player-list").innerHTML=players.length?players.map(player=>`<tr><td><span class="admin-player-record">${playerAvatarMarkup(player,"player-avatar-small")}<button class="table-link" data-open-player="${esc(player.id)}">${esc(player.name)}</button></span></td><td>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}</td><td>${player.position?esc(player.position)+" · ":""}${player.number===null||player.number===undefined?"—":esc(player.number)}</td><td><span class="status-pill ${player.active?"published":"draft"}">${player.active?"Actif":"Inactif"}</span></td><td><button class="text-btn" data-edit-player="${esc(player.id)}">Modifier</button></td></tr>`).join(""):'<tr><td colspan="5"><div class="empty-state">Aucun joueur correspondant.</div></td></tr>';
    if(state.currentPlayerId&&$("#admin-player-profile")&&!$("#admin-player-profile").classList.contains("hidden"))renderPlayerProfile(state.currentPlayerId);
  }
  function renderPlayerProfile(id){
    const player=state.adminPlayers.find(item=>item.id===id);if(!player)return;
    state.currentPlayerId=id;
    const publishedMatches=state.adminMatches.filter(match=>match.status==="published");
    const appearances=playerMatchStats(id,publishedMatches,state.adminEvents);
    const goals=state.events.filter(event=>event.player_id===id&&event.event_type==="goal").length;
    const assists=state.events.filter(event=>event.player_id===id&&event.event_type==="assist").length;
    const awards=publishedMatches.filter(match=>match.mvp_player_id===id).length;
    const profile=$("#admin-player-profile");
    profile.innerHTML=`<div class="admin-card-heading"><div class="admin-team-profile-heading">${playerAvatarMarkup(player,"player-avatar-large")}<span><span class="eyebrow">PROFIL JOUEUR</span><h2>${esc(player.name)}</h2><p>${teamBadgeMarkup(player.team_id,"team-badge-small")} ${esc(teamName(player.team_id))}${player.position?` · ${esc(player.position)}`:""}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""} · ${player.active?"Actif":"Inactif"}</p></span></div><div class="admin-form-actions"><button class="btn btn-outline btn-small" data-edit-player="${esc(player.id)}">Modifier</button><button class="icon-btn" data-back-player-list aria-label="Retour aux joueurs">×</button></div></div><div class="admin-inline-stats"><span><strong>${appearances.length}</strong> matchs répertoriés</span><span><strong>${goals}</strong> buts</span><span><strong>${assists}</strong> passes décisives</span><span><strong>${Number((goals*2+assists*1.5).toFixed(1))}</strong> points</span><span><strong>${awards}</strong> POTM</span></div><h3>Historique des performances publiées</h3>${appearances.length?appearances.slice(0,10).map(({match,goals:playerGoals,assists:playerAssists,points,isMvp})=>`<div class="admin-record"><span><strong>${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))} vs ${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</strong><small>${dateLabel(match.played_at)} · ${playerGoals} but(s) · ${playerAssists} passe(s) · ${points} pts${isMvp?" · POTM":""}</small></span><strong class="admin-record-score">${adminMatchScore(match)}</strong><button class="btn btn-outline btn-small" data-view-match="${esc(match.id)}">Détails</button></div>`).join(""):'<div class="empty-state">Aucune statistique publiée pour ce joueur.</div>'}<p class="table-note">Les apparitions sont comptées lorsqu'un but, une passe décisive ou un titre de joueur du match est enregistré. La présence sans événement n'est pas stockée.</p>`;
    $("#admin-player-directory").classList.add("hidden");profile.classList.remove("hidden");
  }
  function renderAdminMatchHistory(){
    if(!$("#admin-match-history-list"))return;
    const team=$("#admin-match-team-filter").value,status=$("#admin-match-status-filter").value;
    const from=$("#admin-match-date-from").value,to=$("#admin-match-date-to").value;
    const matches=state.adminMatches.filter(match=>(!team||match.home_team_id===team||match.away_team_id===team)&&(!status||match.status===status)&&(!from||match.played_at>=from)&&(!to||match.played_at<=to));
    $("#admin-match-history-list").innerHTML=matches.length?matches.map(match=>`<tr><td>${dateLabel(match.played_at)}</td><td><strong>${esc(teamName(match.home_team_id))} vs ${esc(teamName(match.away_team_id))}</strong><small class="table-subline">${match.venue?esc(match.venue):"Match amical"}</small></td><td><strong>${adminMatchScore(match)}</strong></td><td><span class="status-pill ${match.status==="published"?"published":"draft"}">${match.status==="published"?"Publié":"Brouillon"}</span></td><td><button class="text-btn" data-view-match="${esc(match.id)}">Détails</button></td></tr>`).join(""):'<tr><td colspan="5"><div class="empty-state">Aucun match pour ces filtres.</div></td></tr>';
  }
  function renderHistoryDetail(id){
    const match=state.adminMatches.find(item=>item.id===id);if(!match)return;
    showAdminPage("history");
    const events=matchEvents(id,state.adminEvents);
    const [home,away]=scoreFor(match,state.adminEvents);
    const detail=$("#admin-history-detail");
    const visibleEvents=events.filter(event=>event.event_type==="goal"||!event.related_goal_id);
    detail.innerHTML=`<div class="admin-card-heading"><div><span class="eyebrow">${match.status==="published"?"MATCH PUBLIÉ":"BROUILLON"}</span><h2>${esc(teamName(match.home_team_id))} <strong>${home} – ${away}</strong> ${esc(teamName(match.away_team_id))}</h2><p>${dateLabel(match.played_at)}${match.venue?" · "+esc(match.venue):""}</p></div><div class="admin-form-actions">${match.status==="draft"?`<button class="btn btn-primary btn-small" data-edit-match="${esc(match.id)}">Reprendre le brouillon</button>`:""}<button class="icon-btn" data-close-history-detail aria-label="Fermer le détail">×</button></div></div>${match.summary?`<p>${esc(match.summary)}</p>`:""}${match.mvp?.name?`<p class="detail-mvp">🏆 Joueur du match : ${esc(match.mvp.name)}</p>`:""}<h3>Événements</h3>${visibleEvents.length?visibleEvents.map(event=>{const assist=event.event_type==="goal"?assistsForGoal(event,events):null;return `<div class="admin-record"><span><strong>${event.event_type==="goal"?"⚽ But · "+esc(goalTypeLabel(event.goal_type)):"🎯 Passe décisive"}</strong><small>${esc(playerName(event.player_id))} · ${esc(teamName(state.adminPlayers.find(player=>player.id===event.player_id)?.team_id))}${assist?" · Passe : "+esc(playerName(assist.player_id)):""}</small></span></div>`;}).join(""):'<div class="empty-state">Aucun événement enregistré.</div>'}`;
    $("#admin-history-directory").classList.add("hidden");detail.classList.remove("hidden");
  }
  async function loadAccessRequests(){
    if(state.role!=="owner")return;
    const [requests,admins]=await Promise.all([
      supabase.from("access_requests").select("*").eq("status","pending").order("created_at"),
      supabase.from("admin_users").select("user_id,role,approved").order("role")
    ]);
    $("#access-requests").innerHTML=requests.error?'<p class="empty-state">Impossible de charger les demandes.</p>':(requests.data||[]).map(request=>`<div class="admin-record"><span><strong>${esc(request.email)}</strong><small>Demande du ${new Date(request.created_at).toLocaleDateString("fr-FR")}</small></span><button class="btn btn-primary btn-small" data-approve="${esc(request.id)}" data-email="${esc(request.email)}">Approuver</button></div>`).join("")||'<div class="empty-state">Aucune demande en attente.</div>';
    $("#admin-user-list").innerHTML=admins.error?'<p class="empty-state">Impossible de charger les administrateurs.</p>':(admins.data||[]).filter(admin=>admin.approved).map(admin=>`<div class="admin-record"><span><strong>${admin.role==="owner"?"Propriétaire":"Administrateur"}</strong><small>${esc(admin.user_id)}${admin.user_id===state.user.id?" · Vous":""}</small></span>${admin.user_id===state.user.id?'<span class="status-pill published">Compte actuel</span>':`<button class="danger-btn" data-revoke-admin="${esc(admin.user_id)}">Révoquer</button>`}</div>`).join("")||'<div class="empty-state">Aucun administrateur autorisé.</div>';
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
    $("#match-form-title").textContent="Modifier le brouillon";
    const [actualHome,actualAway]=scoreFor(match,state.adminEvents);
    $("#score-home").value=match.expected_home_score??actualHome;
    $("#score-away").value=match.expected_away_score??actualAway;
    $("#publish-success").classList.add("hidden");
    $("#wizard-next").classList.remove("hidden");
    $("#publish-match").classList.add("hidden");
    $("#save-match-draft").classList.remove("hidden");
    $("#mvp-player").value="";
    setWizardStep(match.expected_home_score==null?2:1);
    renderWizardScoreboard();
    renderGoalForms();
    renderGoalSummary();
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
    const score=wizardScore();
    $("#wizard-home-name").textContent=home?.name||"Première équipe";
    $("#wizard-away-name").textContent=away?.name||"Deuxième équipe";
    $("#wizard-home-badge").innerHTML=home?teamBadgeMarkup(homeId,"team-badge-large"):"";
    $("#wizard-away-badge").innerHTML=away?teamBadgeMarkup(awayId,"team-badge-large"):"";
    renderSelectedTeamBadge(form.elements.home_team,"home");
    renderSelectedTeamBadge(form.elements.away_team,"away");
    $("#score-home-label").textContent=home?.name||"Première équipe";
    $("#score-away-label").textContent=away?.name||"Deuxième équipe";
    $("#wizard-score").textContent=score.every(Number.isFinite)?`${score[0]} : ${score[1]}`:"— : —";
    const result=!score.every(Number.isInteger)?"Score à compléter":score[0]===score[1]?"Match nul":score[0]>score[1]?`${home?.name||"Première équipe"} gagne`:`${away?.name||"Deuxième équipe"} gagne`;
    $("#wizard-result").textContent=state.currentMatch?.status==="published"?"Publié":result;
    $("#score-result").textContent=result;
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
      const teamGoals=goals.filter(goal=>state.adminPlayers.find(player=>player.id===goal.player_id)?.team_id===team.id);
      for(let index=0;index<team.count;index++){
        const goal=teamGoals[index],assist=goal?assistsForGoal(goal):null;
        const eligible=state.adminPlayers.filter(player=>player.team_id===team.id);
        const playerOptions=eligible.map(player=>`<option value="${esc(player.id)}" ${player.id===goal?.player_id?"selected":""}>${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
        const assistOptions=eligible.filter(player=>player.id!==goal?.player_id).map(player=>`<option value="${esc(player.id)}" ${player.id===assist?.player_id?"selected":""}>${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
        cards.push(`<article class="goal-entry-card" data-goal-entry data-team-id="${esc(team.id)}" data-goal-id="${esc(goal?.id||"")}"><div class="goal-entry-heading">${teamBadgeMarkup(team.id,"team-badge-small")}<div><strong>But ${index+1} · ${esc(team.name)}</strong><small>${goal?"Modifier l'événement":"Nouvel événement"}</small></div></div><div class="goal-entry-fields"><label>Buteur<select data-goal-scorer required><option value="">Choisir un joueur</option>${playerOptions}</select></label><label>Type de but<select data-goal-type>${goalTypes.map(([value,label])=>`<option value="${value}" ${(goal?.goal_type||"open_play")===value?"selected":""}>${label}</option>`).join("")}</select></label><label class="goal-assist-toggle"><input data-goal-assisted type="checkbox" ${assist?"checked":""}> Passe décisive</label><label data-assist-field class="${assist?"":"hidden"}">Joueur ayant fait la passe<select data-goal-assist><option value="">Choisir un joueur</option>${assistOptions}</select></label></div></article>`);
      }
    });
    $("#goal-count-label").textContent=`${goals.length} / ${homeCount+awayCount} buts enregistrés`;
    $("#goal-entry-list").innerHTML=cards.join("")||'<p class="empty-state">Aucun but à détailler. Vous pouvez continuer vers le Joueur du match.</p>';
    $("#goal-entry-list").querySelectorAll("[data-goal-entry]").forEach(card=>{
      card.querySelector("[data-goal-scorer]").addEventListener("change",()=>refreshAssistOptions(card));
      card.querySelector("[data-goal-assisted]").addEventListener("change",event=>{
        card.querySelector("[data-assist-field]").classList.toggle("hidden",!event.currentTarget.checked);
        refreshAssistOptions(card);
      });
    });
  }
  function refreshAssistOptions(card){
    const teamId=card.dataset.teamId,scorerId=card.querySelector("[data-goal-scorer]").value,assistSelect=card.querySelector("[data-goal-assist]"),previous=assistSelect.value;
    assistSelect.innerHTML='<option value="">Choisir un joueur</option>'+state.adminPlayers.filter(player=>player.team_id===teamId&&player.id!==scorerId).map(player=>`<option value="${esc(player.id)}">${esc(player.name)}${player.active?"":" (inactif)"}</option>`).join("");
    if([...assistSelect.options].some(option=>option.value===previous))assistSelect.value=previous;
  }
  function renderGoalSummary(){
    const match=state.currentMatch;
    if(!match){$("#current-events").innerHTML="";return;}
    const events=matchEvents(match.id,state.adminEvents),goals=events.filter(event=>event.event_type==="goal");
    const rows=goals.map((goal,index)=>{
      const player=state.adminPlayers.find(item=>item.id===goal.player_id),assist=assistsForGoal(goal);
      return `<div class="admin-record"><span><strong>${esc(teamName(player?.team_id))} · ${esc(player?.name||"Joueur")}</strong><small>${esc(goalTypeLabel(goal.goal_type))} · Passe : ${assist?esc(playerName(assist.player_id)):"Aucune"}</small></span><button type="button" class="danger-btn" data-delete-goal="${esc(goal.id)}" aria-label="Retirer le but ${index+1}">Retirer</button></div>`;
    });
    const legacy=events.filter(event=>event.event_type==="assist"&&!event.related_goal_id).map(event=>`<div class="admin-record"><span><strong>🎯 Passe décisive · ${esc(playerName(event.player_id))}</strong><small>Ancienne saisie non associée à un but</small></span><button type="button" class="danger-btn" data-delete-event="${esc(event.id)}">Retirer</button></div>`);
    $("#current-events").innerHTML=[...rows,...legacy].join("")||'<p class="empty-state">Les détails enregistrés apparaîtront ici.</p>';
  }
  function renderPotm(){
    const match=state.currentMatch;if(!match)return;
    const events=matchEvents(match.id,state.adminEvents),performance=new Map();
    events.forEach(event=>{
      const stats=performance.get(event.player_id)||{goals:0,assists:0};
      stats[event.event_type==="goal"?"goals":"assists"]++;
      performance.set(event.player_id,stats);
    });
    const ranking=[...performance].map(([playerId,stats])=>({...stats,playerId,score:pointsFor(stats),teamId:state.adminPlayers.find(player=>player.id===playerId)?.team_id})).sort((a,b)=>b.score-a.score||playerName(a.playerId).localeCompare(playerName(b.playerId)));
    const high=ranking[0]?.score;
    $("#potm-ranking").innerHTML=ranking.length?ranking.map((entry,index)=>`<article class="potm-ranking-row ${entry.score===high?"recommended":""}"><span class="potm-rank">${index+1}</span><span class="player-avatar">${esc(initials(playerName(entry.playerId)))}</span><span class="potm-player-name"><strong>${esc(playerName(entry.playerId))}</strong><small>${esc(teamName(entry.teamId))} · ${entry.goals} buts · ${entry.assists} passes</small></span><strong class="potm-points">${entry.score.toFixed(1).replace(/\\.0$/,"")} pts</strong>${entry.score===high?'<span class="status-pill published">Suggestion</span>':""}<button type="button" class="btn btn-outline btn-small" data-select-mvp="${esc(entry.playerId)}">Choisir</button></article>`).join(""):'<p class="empty-state">Aucun événement de but ou de passe. Aucun Joueur du match ne peut être suggéré.</p>';
    const select=$("#mvp-player"),selected=select.value||match.mvp_player_id||"";
    select.innerHTML='<option value="">Aucun joueur sélectionné</option>'+ranking.map(entry=>`<option value="${esc(entry.playerId)}">${esc(playerName(entry.playerId))} · ${entry.score.toFixed(1).replace(/\\.0$/,"")} pts</option>`).join("");
    if(selected&&ranking.some(entry=>entry.playerId===selected))select.value=selected;
    const recommended=ranking.filter(entry=>entry.score===high);
    $("#mvp-suggestion").textContent=high===undefined?"Le choix officiel du Joueur du match reste facultatif.":`Recommandation${recommended.length>1?" (égalité)":""} : ${recommended.map(entry=>`${playerName(entry.playerId)} (${entry.score.toFixed(1).replace(/\\.0$/,"")} pts)`).join(" · ")}. Confirmez ou choisissez manuellement.`;
  }
  function renderMatchReview(){
    const match=state.currentMatch;if(!match){$("#match-review").innerHTML="";return;}
    const [home,away]=scoreFor(match,state.adminEvents),goals=matchGoalEvents(match.id),events=matchEvents(match.id,state.adminEvents);
    const selected=$("#mvp-player").value||match.mvp_player_id;
    const goalRows=goals.map(goal=>{
      const scorer=state.adminPlayers.find(player=>player.id===goal.player_id),assist=assistsForGoal(goal);
      return `<div class="match-review-row"><span>${teamBadgeMarkup(scorer?.team_id,"team-badge-small")} ${esc(teamName(scorer?.team_id))}</span><strong>${esc(scorer?.name||"Buteur non défini")}</strong><span>${esc(goalTypeLabel(goal.goal_type))}</span><span>${assist?esc(playerName(assist.player_id)):"Aucune passe"}</span></div>`;
    }).join("");
    $("#match-review").innerHTML=`<div class="match-review-meta"><span>${dateLabel(match.played_at)}</span><span>${match.venue?esc(match.venue):"Lieu non renseigné"}</span></div><div class="match-review-score"><span>${teamBadgeMarkup(match.home_team_id,"team-badge-small")} ${esc(teamName(match.home_team_id))}</span><strong>${home} – ${away}</strong><span>${teamBadgeMarkup(match.away_team_id,"team-badge-small")} ${esc(teamName(match.away_team_id))}</span><b>${home===away?"Match nul":home>away?`${esc(teamName(match.home_team_id))} gagne`:`${esc(teamName(match.away_team_id))} gagne`}</b></div><h3>Buts et passes</h3><div class="match-review-table"><div class="match-review-row heading"><span>Équipe</span><span>Buteur</span><span>Type</span><span>Passe</span></div>${goalRows||'<p class="empty-state">Aucun but enregistré.</p>'}</div><p class="match-review-potential">Joueur du match suggéré : ${esc($("#mvp-suggestion").textContent||"Aucune suggestion.")}</p><p class="match-review-confirmed">Choix officiel : <strong>${selected?esc(playerName(selected)):"Non désigné"}</strong></p><p class="form-hint muted small">${events.filter(event=>event.event_type==="assist"&&!event.related_goal_id).length?"Ce brouillon contient aussi des passes issues d'anciennes saisies non associées à un but. ":""}Les statistiques publiques ne sont mises à jour qu'après publication.</p>`;
  }
  function resetMatchForm(){
    const form=$("#match-form");
    form.reset();form.elements.id.value="";$("#score-home").value="0";$("#score-away").value="0";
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
    $("#potm-ranking").innerHTML="";
    $("#match-review").innerHTML="";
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
  async function copyMatchLink(id,statusElement=null){
    if(!id){msg(statusElement,"Lien du match indisponible.","error");return;}
    const url=matchUrl(id);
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
    msg(statusElement,"Lien copié dans le presse-papiers.","success");
    toast("Lien du match copié.");
  }
  async function init(){
    const saved=localStorage.getItem("fp-theme");setTheme(saved||"light",false);
    document.addEventListener("error",event=>{
      if(event.target.matches?.(".team-badge-logo,.player-avatar-photo"))event.target.hidden=true;
    },true);
    $("#theme-toggle").addEventListener("click",toggleTheme);
    $("#admin-theme-toggle").addEventListener("click",toggleTheme);
    $("#mobile-menu").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
    $$(".nav-link").forEach(b=>b.addEventListener("click",()=>navigatePublicView(b.dataset.view)));
    $$("[data-go]").forEach(b=>b.addEventListener("click",()=>navigatePublicView(b.dataset.go)));
    $("#admin-open").addEventListener("click",()=>state.user&&state.role?showAdminPage("dashboard"):$("#admin-modal").classList.remove("hidden"));
    $$("[data-close-modal]").forEach(b=>b.addEventListener("click",()=>$("#admin-modal").classList.add("hidden")));
    $("#admin-sidebar-toggle").addEventListener("click",()=>{$("#admin-sidebar").classList.toggle("open");$("#admin-sidebar-backdrop").classList.toggle("hidden");});
    $("#admin-sidebar-backdrop").addEventListener("click",()=>{$("#admin-sidebar").classList.remove("open");$("#admin-sidebar-backdrop").classList.add("hidden");});
    $("#admin-back-to-site").addEventListener("click",showPublicSite);
    document.addEventListener("click",e=>{
      const nav=e.target.closest("[data-admin-page]");if(nav){e.preventDefault();showAdminPage(nav.dataset.adminPage);}
      const match=e.target.closest("[data-match]");if(match){e.preventDefault();openMatch(match.dataset.match);}
      const publicTeam=e.target.closest("[data-team]");if(publicTeam){e.preventDefault();openTeam(publicTeam.dataset.team);}
      const publicPlayer=e.target.closest("[data-player]");if(publicPlayer){e.preventDefault();openPlayer(publicPlayer.dataset.player);}
      const copyPublic=e.target.closest("[data-copy-match]");if(copyPublic){e.preventDefault();copyMatchLink(copyPublic.dataset.copyMatch);}
      const edit=e.target.closest("[data-edit-match]");if(edit)openAdminMatch(edit.dataset.editMatch);
      const viewMatch=e.target.closest("[data-view-match]");if(viewMatch)renderHistoryDetail(viewMatch.dataset.viewMatch);
      const team=e.target.closest("[data-open-team]");if(team)renderTeamProfile(team.dataset.openTeam);
      const addPlayerToTeam=e.target.closest("[data-add-player-to-team]");if(addPlayerToTeam)openPlayerForm(null,addPlayerToTeam.dataset.addPlayerToTeam);
      const editTeam=e.target.closest("[data-edit-team]");if(editTeam)editTeamForm(editTeam.dataset.editTeam);
      if(e.target.closest("[data-back-team-list]")){$("#admin-team-profile").classList.add("hidden");$("#admin-team-directory").classList.remove("hidden");}
      const player=e.target.closest("[data-open-player]");if(player){showAdminPage("players");renderPlayerProfile(player.dataset.openPlayer);}
      const editPlayer=e.target.closest("[data-edit-player]");if(editPlayer)editPlayerForm(editPlayer.dataset.editPlayer);
      if(e.target.closest("[data-back-player-list]")){$("#admin-player-profile").classList.add("hidden");$("#admin-player-directory").classList.remove("hidden");}
      const dele=e.target.closest("[data-delete-event]");if(dele)deleteEvent(dele.dataset.deleteEvent);
      const deleteGoalButton=e.target.closest("[data-delete-goal]");if(deleteGoalButton)deleteGoal(deleteGoalButton.dataset.deleteGoal);
      const chooseMvp=e.target.closest("[data-select-mvp]");if(chooseMvp){$("#mvp-player").value=chooseMvp.dataset.selectMvp;renderMatchReview();msg($("#publish-message"),"Sélection enregistrée dans le brouillon. Confirmez à l'étape suivante.","success");}
      const wizardStep=e.target.closest("[data-wizard-goto]");if(wizardStep)navigateWizardTo(Number(wizardStep.dataset.wizardGoto));
      const approve=e.target.closest("[data-approve]");if(approve)approveRequest(approve.dataset.approve,approve.dataset.email);
      const revoke=e.target.closest("[data-revoke-admin]");if(revoke)revokeAdmin(revoke.dataset.revokeAdmin);
      if(e.target.closest("[data-close-history-detail]")){$("#admin-history-detail").classList.add("hidden");$("#admin-history-directory").classList.remove("hidden");}
      if(e.target.closest("[data-close-team-form]"))$("#team-form").classList.add("hidden");
      if(e.target.closest("[data-close-player-form]")){state.playerFormTeamId=null;$("#player-admin-form select[name=team_id]").disabled=false;$("#player-admin-form").classList.add("hidden");}
    });
    $("#login-form").addEventListener("submit",login);
    $("#access-form").addEventListener("submit",requestAccess);
    $("#logout-btn").addEventListener("click",async()=>{const {error}=await supabase.auth.signOut();if(error){toast(error.message);return;}state.user=null;state.role=null;updateAdminUI();toast("Déconnexion réussie.");});
    $("#team-create-open").addEventListener("click",()=>openTeamForm());
    $("#player-create-open").addEventListener("click",()=>openPlayerForm());
    $("#new-match-button").addEventListener("click",()=>{
      if($("#match-form").elements.id.value&&!confirm("Abandonner les modifications non enregistrées de ce brouillon ?"))return;
      resetMatchForm();
    });
    $("#team-form").addEventListener("submit",saveTeam);
    $("#player-admin-form").addEventListener("submit",savePlayer);
    $("#admin-player-search").addEventListener("input",renderAdminPlayers);
    $("#admin-player-team-filter").addEventListener("change",renderAdminPlayers);
    $("#admin-player-status-filter").addEventListener("change",renderAdminPlayers);
    $("#public-player-search").addEventListener("input",renderPlayerDirectory);
    $("#public-player-team-filter").addEventListener("change",renderPlayerDirectory);
    ["admin-match-team-filter","admin-match-status-filter","admin-match-date-from","admin-match-date-to"].forEach(id=>$("#"+id).addEventListener("change",renderAdminMatchHistory));
    $("#match-form").addEventListener("submit",event=>{
      if(state.wizardStep===1)createMatch(event);
      else event.preventDefault();
    });
    $("#wizard-next").addEventListener("click",advanceWizard);
    $("#wizard-back").addEventListener("click",()=>setWizardStep(state.wizardStep-1));
    $("#save-match-draft").addEventListener("click",saveMatchDraft);
    $("#match-form select[name=home_team]").addEventListener("change",event=>{
      const away=$("#match-form select[name=away_team]");
      away.querySelectorAll("option").forEach(option=>{option.disabled=option.value===event.currentTarget.value;});
      if(away.value===event.currentTarget.value)away.value=[...away.options].find(option=>!option.disabled)?.value||"";
      renderWizardScoreboard();
    });
    $("#match-form select[name=away_team]").addEventListener("change",renderWizardScoreboard);
    ["#score-home","#score-away"].forEach(selector=>$(selector).addEventListener("input",()=>{
      renderWizardScoreboard();
      if(state.wizardStep===3)renderGoalForms();
    }));
    $("#mvp-player").addEventListener("change",renderMatchReview);
    $("#publish-match").addEventListener("click",publishMatch);
    $("#copy-match-link").addEventListener("click",()=>copyMatchLink($("#view-published-match").dataset.match,$("#copy-match-status")));
    $("#view-published-match").addEventListener("click",()=>{
      const id=$("#view-published-match").dataset.match;
      if(!id)return;
      showPublicSite();openMatch(id);
    });
    if(!supabase){
      renderSetupNotice();
      const params=new URLSearchParams(location.search);
      const route=params.has("match")?"match":params.has("team")?"team":params.has("player")?"player":null;
      if(route)showPublicLoadError(route);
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
        refreshUser().then(loadAll).catch(error=>{
          console.error("Unable to refresh application after an auth state change",error);
          toast("Impossible de mettre à jour la session. Rechargez la page.");
        });
      },0);
    });
    if(requestedAdmin&&!state.user)$("#admin-modal").classList.remove("hidden");
    const params=new URLSearchParams(location.search);
    if(!params.has("admin")){
      const route=params.has("match")?"match":params.has("team")?"team":params.has("player")?"player":null;
      if(route){
        if(!dataLoaded)showPublicLoadError(route);
        else if(route==="match")openMatch(params.get("match"),false);
        else if(route==="team")openTeam(params.get("team"),false);
        else openPlayer(params.get("player"),false);
      }
    }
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
  async function requestAccess(e){e.preventDefault();const email=new FormData(e.currentTarget).get("email").trim().toLowerCase();const {error}=await supabase.from("access_requests").insert({email,status:"pending"});msg($("#access-message"),error?error.message:"Demande envoyée. Le propriétaire doit l'approuver.",error?"error":"success");}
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
      try{
        const logoUrl=await uploadProfileImage("teams",teamId,logoFile);
        const {error}=await supabase.from("teams").update({logo_url:logoUrl}).eq("id",teamId);
        if(error)throw error;
      }catch(error){
        form.elements.id.value=teamId;
        msg($("#team-message"),`Équipe enregistrée, mais le logo n'a pas été sauvegardé : ${imageUploadError(error)}`,"error");
        await loadAll();
        return;
      }
    }
    msg($("#team-message"),"Équipe enregistrée.","success");form.reset();form.classList.add("hidden");await loadAll();toast("Équipe enregistrée.");
  }
  function openPlayerForm(player=null,teamId=""){
    const form=$("#player-admin-form");form.reset();form.elements.id.value=player?.id||"";
    state.playerFormTeamId=!player&&teamId?teamId:null;
    form.elements.name.value=player?.name||"";form.elements.team_id.value=player?.team_id||teamId||state.teams[0]?.id||"";
    form.elements.team_id.disabled=Boolean(state.playerFormTeamId);
    form.elements.position.value=player?.position||"";
    form.elements.number.value=player?.number??"";form.elements.active.value=player?.active===false?"false":"true";
    $("#player-form-title").textContent=player?"Modifier le joueur":"Ajouter un joueur";
    msg($("#player-message"),"");form.classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"center"});
  }
  function editPlayerForm(id){const player=state.adminPlayers.find(item=>item.id===id);if(player)openPlayerForm(player);}
  async function savePlayer(e){
    e.preventDefault();
    const form=e.currentTarget,fields=new FormData(form),id=String(fields.get("id")||"");
    const payload={name:String(fields.get("name")||"").trim(),team_id:state.playerFormTeamId||fields.get("team_id"),position:String(fields.get("position")||"").trim()||null,number:fields.get("number")?Number(fields.get("number")):null,active:fields.get("active")==="true"};
    let playerId=id;
    if(id){
      const {error}=await supabase.from("players").update(payload).eq("id",id);
      if(error){msg($("#player-message"),friendlyDbError(error),"error");return;}
    }else{
      const {data,error}=await supabase.from("players").insert(payload).select("id").single();
      if(error){msg($("#player-message"),friendlyDbError(error),"error");return;}
      playerId=data.id;
    }
    const photoFile=form.elements.photo_file.files[0];
    if(photoFile){
      try{
        const photoUrl=await uploadProfileImage("players",playerId,photoFile);
        const {error}=await supabase.from("players").update({photo_url:photoUrl}).eq("id",playerId);
        if(error)throw error;
      }catch(error){
        form.elements.id.value=playerId;
        state.playerFormTeamId=payload.team_id;
        form.elements.team_id.disabled=true;
        msg($("#player-message"),`Joueur enregistré, mais la photo n'a pas été sauvegardée : ${imageUploadError(error)}`,"error");
        await loadAll();
        return;
      }
    }
    state.playerFormTeamId=null;form.elements.team_id.disabled=false;
    msg($("#player-message"),"Joueur enregistré.","success");form.reset();form.classList.add("hidden");await loadAll();toast("Joueur enregistré.");
  }
  async function createMatch(e){
    e?.preventDefault();
    const form=e?.currentTarget||$("#match-form");
    if(!form.reportValidity())return false;
    const f=new FormData(form);
    const id=String(f.get("id")||"");
    const home=f.get("home_team"),away=f.get("away_team"),playedAt=f.get("played_at");
    if(!playedAt){msg($("#match-message"),"Indiquez la date du match.","error");return false;}
    if(!home||!away||home===away){msg($("#match-message"),"Choisissez deux équipes différentes.","error");return false;}
    const payload={played_at:playedAt,home_team_id:home,away_team_id:away,venue:f.get("venue")||null,summary:f.get("summary")||null};
    if(id){
      const {data,error}=await supabase.from("matches").update(payload).eq("id",id).eq("status","draft").select("id").maybeSingle();
      if(error){msg($("#match-message"),friendlyDbError(error),"error");return false;}
      if(!data){msg($("#match-message"),"Ce brouillon n'existe plus ou a déjà été publié. Rechargez-le avant de continuer.","error");return false;}
      await loadAll();
      await openAdminMatch(id,false);
      setWizardStep(2);
      return true;
    }
    const {data,error}=await supabase.from("matches").insert({...payload,status:"draft",created_by:state.user.id}).select("id").single();
    if(error){msg($("#match-message"),friendlyDbError(error),"error");return false;}
    await loadAll();
    await openAdminMatch(data.id,false);
    setWizardStep(2);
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
    const entries=$$("[data-goal-entry]",$("#goal-entry-list")),goals=matchGoalEvents(match.id),[homeCount,awayCount]=wizardScore();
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
      const assistEnabled=card.querySelector("[data-goal-assisted]").checked;
      const assistId=assistEnabled?card.querySelector("[data-goal-assist]").value:null;
      const assist=state.adminPlayers.find(player=>player.id===assistId);
      if(!scorer||scorer.team_id!==card.dataset.teamId)return {error:"Choisissez un buteur appartenant à l'équipe affichée."};
      if(assistEnabled&&(!assist||assist.team_id!==scorer.team_id||assist.id===scorer.id))return {error:"La passe doit être attribuée à un autre joueur de la même équipe."};
      return {card,scorerId,assistId,goalType:card.querySelector("[data-goal-type]").value,teamId:card.dataset.teamId};
    });
    const invalid=desired.find(item=>item.error);
    if(invalid){msg($("#goal-message"),invalid.error,"error");return false;}
    const keepByTeam=new Map([[match.home_team_id,0],[match.away_team_id,0]]);
    for(const entry of desired){
      const goalId=entry.card.dataset.goalId;
      let goal=goalId?goals.find(item=>item.id===goalId):null;
      if(goal){
        const {error}=await supabase.from("match_events").update({player_id:entry.scorerId,goal_type:entry.goalType}).eq("id",goal.id);
        if(error)return reloadGoalStep(friendlyDbError(error));
      }else{
        const {data,error}=await supabase.from("match_events").insert({match_id:match.id,player_id:entry.scorerId,event_type:"goal",goal_type:entry.goalType}).select("id").single();
        if(error)return reloadGoalStep(friendlyDbError(error));
        goal={id:data.id,match_id:match.id,player_id:entry.scorerId,event_type:"goal",goal_type:entry.goalType};
      }
      keepByTeam.set(entry.teamId,(keepByTeam.get(entry.teamId)||0)+1);
      const assist=assistsForGoal(goal);
      if(entry.assistId){
        if(assist){
          const {error}=await supabase.from("match_events").update({player_id:entry.assistId,related_goal_id:goal.id}).eq("id",assist.id);
          if(error)return reloadGoalStep(friendlyDbError(error));
        }else{
          const {error}=await supabase.from("match_events").insert({match_id:match.id,player_id:entry.assistId,event_type:"assist",related_goal_id:goal.id});
          if(error)return reloadGoalStep(friendlyDbError(error));
        }
      }else if(assist){
        const {error}=await supabase.from("match_events").delete().eq("id",assist.id);
        if(error)return reloadGoalStep(friendlyDbError(error));
      }
    }
    for(const teamId of [match.home_team_id,match.away_team_id]){
      const teamGoals=goals.filter(goal=>state.adminPlayers.find(player=>player.id===goal.player_id)?.team_id===teamId);
      for(const surplus of teamGoals.slice(keepByTeam.get(teamId)||0)){
        const {error}=await supabase.from("match_events").delete().eq("id",surplus.id);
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
    const teamId=state.adminPlayers.find(player=>player.id===goal.player_id)?.team_id;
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
    if(id&&!participantIds.has(id)){msg($("#publish-message"),"Le Joueur du match doit avoir une statistique enregistrée dans ce match.","error");return false;}
    const matchId=state.currentMatch.id;
    const {error}=await supabase.from("matches").update({mvp_player_id:id}).eq("id",matchId);
    if(error){msg($("#publish-message"),friendlyDbError(error),"error");return false;}
    state.currentMatch={...state.currentMatch,mvp_player_id:id};
    state.adminMatches=state.adminMatches.map(match=>match.id===matchId?{...match,mvp_player_id:id}:match);
    msg($("#publish-message"),"Choix du Joueur du match enregistré.","success");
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
      toast("Brouillon enregistré. Vous pourrez le reprendre plus tard.");
      msg($("#review-message"),"Brouillon enregistré. Les données restent privées jusqu'à publication.","success");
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
      msg($("#publish-message"),"Le Joueur du match doit être un participant enregistré.","error");return;
    }
    const {data,error}=await supabase.from("matches").update({status:"published",mvp_player_id:selectedMvp||null}).eq("id",match.id).eq("status","draft").select("id").maybeSingle();
    if(error){msg($("#review-message"),friendlyDbError(error),"error");return;}
    if(!data){msg($("#review-message"),"Le brouillon a changé depuis son chargement. Rechargez-le avant de continuer.","error");return;}
    const publishedMatch={...match,status:"published"};
    state.adminMatches=state.adminMatches.map(item=>item.id===match.id?publishedMatch:item);
    state.matches=[publishedMatch,...state.matches.filter(item=>item.id!==match.id)];
    state.events=[...state.events.filter(event=>event.match_id!==match.id),...matchEvents(match.id,state.adminEvents)];
    await loadAll();
    const updated=state.adminMatches.find(item=>item.id===match.id)||publishedMatch;
    state.currentMatch=updated;
    renderWizardScoreboard();
    setWizardStep(5);
    showPublishSuccess(updated);
    msg($("#review-message"),"Match publié. Le lien peut être partagé.","success");
    toast("Match publié. Votre lien permanent est prêt.");
  }
  async function approveRequest(id,email){const {data,error}=await supabase.rpc("approve_admin_request",{request_id:id,requested_email:email});if(error)toast(error.message);else{toast("Accès approuvé. L'utilisateur doit créer son compte avec cet e-mail.");await loadAccessRequests();}}
  async function revokeAdmin(id){
    if(state.role!=="owner"||id===state.user?.id)return;
    if(!confirm("Révoquer l'accès de cet administrateur ?"))return;
    const {data,error}=await supabase.from("admin_users").update({approved:false}).eq("user_id",id).select("user_id").maybeSingle();
    if(error){toast(friendlyDbError(error));return;}
    if(!data){toast("Cet accès n'existe plus ou a déjà été révoqué.");return;}
    toast("Accès administrateur révoqué.");await loadAccessRequests();
  }
  window.addEventListener("popstate",()=>{
    const params=new URLSearchParams(location.search),adminPage=params.get("admin"),matchId=params.get("match");
    if(state.user&&state.role&&adminPage){showAdminPage(adminPage,false);return;}
    setAdminLayout(false);
    if(matchId)openMatch(matchId,false);
    else if(params.has("team"))openTeam(params.get("team"),false);
    else if(params.has("player"))openPlayer(params.get("player"),false);
    else showView("home");
  });
  document.addEventListener("DOMContentLoaded",init);
})();