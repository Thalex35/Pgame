/* Football Pisale — vanilla JS + Supabase */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const supabase = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const state = {teams:[],players:[],matches:[],events:[],adminPlayers:[],adminMatches:[],adminEvents:[],currentMatch:null,currentTeamId:null,currentPlayerId:null,user:null,role:null};
  let loginInProgress=false;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateLabel = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'}) : "Date inconnue";
  const msg = (el, text, type="") => { if(!el) return; el.textContent=text; el.className=`form-message ${type}`; };
  const toast = text => { const el=$("#toast"); el.textContent=text; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); };
  const teamName = id => state.teams.find(t=>t.id===id)?.name || "Équipe";
  const playerName = id => state.adminPlayers.find(p=>p.id===id)?.name || state.players.find(p=>p.id===id)?.name || "Joueur";
  const pointsFor = p => p.goals*2 + p.assists*1.5;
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
      const {data,error}=await supabase.from("match_events").select("*").in("match_id",publishedIds);
      if(error){console.error(error);toast("Impossible de charger les statistiques publiées.");return false;}
      state.events=data||[];
    }else state.events=[];
    if(state.user&&state.role){
      const [adminMatches,adminEvents,adminPlayers]=await Promise.all([
        supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name)").order("played_at",{ascending:false}),
        supabase.from("match_events").select("*"),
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
  const initials=name=>String(name||"FP").trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();
  function teamBadgeMarkup(id){const team=state.teams.find(item=>item.id===id);return `<span class="team-badge" aria-hidden="true">${esc(team?.short_name||initials(team?.name||"FP"))}</span>`;}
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
    const matches=state.matches.filter(match=>match.home_team_id===team.id||match.away_team_id===team.id);
    const goals=state.events.filter(event=>event.event_type==="goal"&&state.players.find(player=>player.id===event.player_id)?.team_id===team.id).length;
    return `<article class="public-team-card"><button class="team-card-main" data-team="${esc(team.id)}"><span class="team-badge team-badge-large">${esc(team.short_name||initials(team.name))}</span><span><strong>${esc(team.name)}</strong><small>${esc(team.short_name||"Équipe")}</small></span><span class="team-card-arrow" aria-hidden="true">↗</span></button><div class="team-card-stats"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${matches.length}</strong> matchs</span><span><strong>${goals}</strong> buts</span></div></article>`;
  }
  function renderPlayerDirectory(){
    const search=$("#public-player-search").value.trim().toLocaleLowerCase("fr");
    const stats=aggregate();
    const visible=state.players.filter(player=>player.active&&(!search||player.name.toLocaleLowerCase("fr").includes(search)||teamName(player.team_id).toLocaleLowerCase("fr").includes(search)));
    $("#all-players").innerHTML=visible.length?visible.map(player=>{
      const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0,mvp:0};
      return `<button class="player-card public-player-card" data-player="${esc(player.id)}"><span class="player-avatar">${esc(initials(player.name))}</span><span class="player-card-copy"><strong>${esc(player.name)}</strong><small>${esc(teamName(player.team_id))}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""}</small></span><span class="player-card-points"><strong>${pointsFor(performance)}</strong><small>PTS</small></span><span class="player-card-record">${performance.goals} ⚽ <span>${performance.assists} 🎯</span></span></button>`;
    }).join(""):'<div class="empty-state">Aucun joueur ne correspond à cette recherche.</div>';
  }
  function renderPublic(){
    const stats=aggregate(), goals=stats.reduce((n,p)=>n+p.goals,0), assists=stats.reduce((n,p)=>n+p.assists,0);
    $("#stat-matches").textContent=state.matches.length; $("#stat-goals").textContent=goals; $("#stat-assists").textContent=assists; $("#stat-players").textContent=state.players.length;
    $("#last-updated").textContent="Mis à jour : "+new Date().toLocaleDateString("fr-FR");
    $("#featured-match").innerHTML=state.matches.length?matchMarkup(state.matches[0],true):'<div class="hero-score-card"><span class="score-card-top">RÉSULTAT RÉCENT</span><div class="empty-state">Les résultats apparaîtront ici après le premier match publié.</div></div>';
    $("#recent-matches").innerHTML=state.matches.length?state.matches.slice(0,3).map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#all-matches").innerHTML=state.matches.length?state.matches.map(match=>matchMarkup(match)).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#top-players").innerHTML=stats.length?stats.slice(0,5).map((p,i)=>`<div class="leader-row"><span class="rank-number">${i+1}</span><span class="leader-name">${esc(p.name)}<small>${esc(p.team)} · ${p.goals} buts · ${p.assists} passes</small></span><strong class="leader-score">${pointsFor(p)}</strong></div>`).join(""):'<div class="empty-state">Ajoutez les joueurs et les statistiques pour commencer.</div>';
    $("#home-teams").innerHTML=state.teams.slice(0,3).map(publicTeamCard).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    $("#all-teams").innerHTML=state.teams.map(publicTeamCard).join("")||'<div class="empty-state">Aucune équipe enregistrée.</div>';
    renderPlayerDirectory();
    $("#ranking-body").innerHTML=stats.length?stats.map((p,i)=>`<tr><td>${i+1}</td><td><strong>${esc(p.name)}</strong>${p.mvp?` 🏆 <small>${p.mvp} POTM</small>`:""}</td><td>${esc(p.team)}</td><td>${p.goals}</td><td>${p.assists}</td><td><strong>${pointsFor(p).toFixed(1).replace(/\.0$/,"")}</strong></td></tr>`).join(""):'<tr><td colspan="6" class="empty-state">Aucune statistique disponible.</td></tr>';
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
    const renderEvent=event=>`<div class="match-event-row"><span class="match-event-icon">${event.event_type==="goal"?"⚽":"🎯"}</span><span><button class="inline-profile-link" data-player="${esc(event.player_id)}">${esc(playerName(event.player_id))}</button><small>${event.event_type==="goal"?"But marqué":"Passe décisive"} · ${esc(teamName(state.players.find(player=>player.id===event.player_id)?.team_id))}</small></span><strong>${event.event_type==="goal"?"+2 pts":"+1,5 pts"}</strong></div>`;
    $("#match-detail").innerHTML=`<article class="public-detail-card match-detail-public"><div class="match-detail-heading"><div><span class="eyebrow">RÉSULTAT FINAL</span><p>${dateLabel(match.played_at)}${match.venue?` · ${esc(match.venue)}`:""}</p></div><span class="match-status-pill">${home===away?"NUL":"TERMINÉ"}</span></div><div class="match-detail-scoreboard">${teamLinkMarkup(match.home_team_id)}<div class="match-detail-score"><strong>${home}<i>–</i>${away}</strong><span>${esc(outcome)}</span></div>${teamLinkMarkup(match.away_team_id)}</div>${match.summary?`<p class="match-summary">${esc(match.summary)}</p>`:""}${match.mvp?.name?`<div class="detail-mvp"><span>🏆</span><div><small>JOUEUR DU MATCH</small><button class="inline-profile-link" data-player="${esc(match.mvp_player_id)}">${esc(match.mvp.name)}</button></div></div>`:""}<section class="match-detail-events"><div class="panel-heading"><div><span class="eyebrow">FAITS DE MATCH</span><h3>Événements</h3></div><span class="event-count">${goals.length} buts · ${assists.length} passes</span></div>${events.length?events.map(renderEvent).join(""):'<div class="empty-state">Aucun événement détaillé pour ce match.</div>'}</section><div class="match-detail-share"><span><strong>Partager le résultat</strong><small>Le lien reste associé à ce match.</small></span><a class="btn btn-whatsapp" href="${whatsappUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a><button class="btn btn-outline" data-copy-match="${esc(match.id)}">Copier le lien</button></div></article>`;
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
    const stats=aggregate().filter(player=>state.players.find(item=>item.id===player.id)?.team_id===id);
    const totalGoals=stats.reduce((sum,player)=>sum+player.goals,0),totalAssists=stats.reduce((sum,player)=>sum+player.assists,0);
    const matchRows=matches.map(match=>matchMarkup(match)).join("");
    $("#team-detail").innerHTML=`<article class="team-profile-card"><header class="team-profile-hero"><span class="team-badge team-badge-xl">${esc(team.short_name||initials(team.name))}</span><div><span class="eyebrow">ÉQUIPE</span><h1>${esc(team.name)}</h1><p>${esc(team.short_name||"Football Pisale")}</p></div></header><div class="team-profile-stats"><article><strong>${roster.length}</strong><span>Joueurs actifs</span></article><article><strong>${matches.length}</strong><span>Matchs publiés</span></article><article><strong>${totalGoals}</strong><span>Buts</span></article><article><strong>${totalAssists}</strong><span>Passes décisives</span></article></div><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">L'EFFECTIF</span><h2>Joueurs</h2></div></div><div class="players-grid">${roster.length?roster.map(player=>{const performance=stats.find(item=>item.id===player.id)||{goals:0,assists:0};return `<button class="player-card public-player-card" data-player="${esc(player.id)}"><span class="player-avatar">${esc(initials(player.name))}</span><span class="player-card-copy"><strong>${esc(player.name)}</strong><small>${player.number!==null&&player.number!==undefined?"#"+player.number:"Joueur"}</small></span><span class="player-card-points"><strong>${pointsFor(performance)}</strong><small>PTS</small></span></button>`;}).join(""):'<div class="empty-state">Aucun joueur actif dans cette équipe.</div>'}</div></section><section class="profile-section"><div class="section-heading"><div><span class="eyebrow">RÉSULTATS</span><h2>Matchs de l'équipe</h2></div></div><div class="public-match-grid">${matchRows||'<div class="empty-state">Aucun match publié.</div>'}</div></section></article>`;
    showView("team-detail");
    document.title=`${team.name} | Football Pisale`;
    $('meta[name="description"]').content=`Effectif, résultats et statistiques de ${team.name} sur Football Pisale.`;
    if(pushHistory)setPublicRoute("team",id);
  }
  function openPlayer(id,pushHistory=true){
    const player=state.players.find(item=>item.id===id);    if(!player)return;
    const performance=aggregate().find(item=>item.id===id)||{goals:0,assists:0,mvp:0};
    const events=state.events.filter(event=>event.player_id===id);
    const matches=state.matches.filter(match=>events.some(event=>event.match_id===match.id));
    const matchRows=matches.map(match=>{
      const playerEvents=events.filter(event=>event.match_id===match.id);
      const [home,away]=scoreFor(match);
      return `<article class="player-match-row"><span>${dateLabel(match.played_at)}</span><strong>${esc(teamName(match.home_team_id))} ${home}–${away} ${esc(teamName(match.away_team_id))}</strong><small>${playerEvents.filter(event=>event.event_type==="goal").length} buts · ${playerEvents.filter(event=>event.event_type==="assist").length} passes</small><a class="text-btn" href="?match=${encodeURIComponent(match.id)}" data-match="${esc(match.id)}">Voir →</a></article>`;
    }).join("");
    $("#player-detail").innerHTML=`<article class="player-profile-card"><header class="player-profile-hero"><span class="player-avatar player-avatar-xl">${esc(initials(player.name))}</span><div><span class="eyebrow">PROFIL JOUEUR</span><h1>${esc(player.name)}</h1><a href="?team=${encodeURIComponent(player.team_id)}" data-team="${esc(player.team_id)}">${esc(teamName(player.team_id))}</a>${player.number!==null&&player.number!==undefined?`<span class="player-number">N° ${player.number}</span>`:""}</div></header><div class="team-profile-stats player-profile-stats"><article><strong>${matches.length}</strong><span>Matchs avec événement</span></article><article><strong>${performance.goals}</strong><span>Buts</span></article><article><strong>${performance.assists}</strong><span>Passes décisives</span></article><article><strong>${pointsFor(performance)}</strong><span>Points</span></article></div>${performance.mvp?`<div class="player-honors">🏆 Joueur du match · ${performance.mvp}</div>`:""}<section class="profile-section"><div class="section-heading"><div><span class="eyebrow">PARCOURS</span><h2>Historique des matchs</h2></div></div><div class="player-match-history">${matchRows||'<div class="empty-state">Aucune statistique publiée pour ce joueur.</div>'}</div><p class="table-note">Le schéma actuel ne stocke pas la présence des joueurs sans but ou passe décisive.</p></section></article>`;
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
      ["admin-stat-matches","admin-stat-teams","admin-stat-players","admin-stat-goals"].forEach(id=>$("#"+id).textContent="—");
      ["admin-recent-matches","admin-top-performers","admin-activity-list","admin-draft-list","admin-team-directory","admin-player-list","admin-match-history-list","access-requests","admin-user-list","current-events","admin-history-detail","admin-team-profile","admin-player-profile"].forEach(id=>$("#"+id).innerHTML="");
      $("#event-editor").classList.add("hidden");
      $("#admin-team-profile").classList.add("hidden");
      $("#admin-team-directory").classList.remove("hidden");
      $("#admin-player-profile").classList.add("hidden");
      $("#admin-player-directory").classList.remove("hidden");
      $("#admin-history-detail").classList.add("hidden");
      $("#admin-history-directory").classList.remove("hidden");
      $("#event-match-label").textContent="";
      $("#mvp-player").innerHTML='<option value="">Aucun joueur sélectionné</option>';
      $("#mvp-suggestion").textContent="";
      $('#event-form select[name="player_id"]').innerHTML="";
      $("#record-match-score").textContent="0 – 0";
      ["team-form","player-admin-form","event-form"].forEach(id=>$("#"+id).reset());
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
    return `<div class="admin-record"><span><strong>${esc(teamName(match.home_team_id))} <small>vs</small> ${esc(teamName(match.away_team_id))}</strong><small>${dateLabel(match.played_at)} · ${match.venue?esc(match.venue)+" · ":""}${match.adminStatus||status}</small></span><strong class="admin-record-score">${adminMatchScore(match)}</strong><button class="btn btn-outline btn-small" ${action}="${esc(match.id)}">${actionLabel}</button></div>`;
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
    $("#admin-top-performers").innerHTML=rankings.length?rankings.slice(0,5).map((player,index)=>`<div class="admin-chart-row"><span class="admin-chart-rank">${index+1}</span><span class="admin-chart-name">${esc(player.name)}<small>${esc(player.team)}</small><i style="width:${Math.max(4,Math.round(pointsFor(player)/maxScore*100))}%"></i></span><strong>${pointsFor(player).toFixed(1).replace(/\.0$/,"")}</strong></div>`).join(""):'<div class="empty-state">Aucune statistique publiée pour le moment.</div>';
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
    setSelectOptions($('#player-admin-form select[name="team_id"]'),options);
    setSelectOptions($("#admin-player-team-filter"),'<option value="">Toutes les équipes</option>'+options);
    setSelectOptions($("#admin-match-team-filter"),'<option value="">Toutes les équipes</option>'+options);
    $("#event-form select[name=player_id]").innerHTML=state.adminPlayers.filter(player=>player.active).map(player=>`<option value="${esc(player.id)}">${esc(player.name)} (${esc(teamName(player.team_id))})</option>`).join("");
  }
  function setSelectOptions(select,options){
    const previous=select.value;
    select.innerHTML=options;
    if([...select.options].some(option=>option.value===previous))select.value=previous;
  }
  function renderAdminTeams(){
    $("#admin-team-directory").innerHTML=state.teams.length?state.teams.map(team=>{
      const roster=state.adminPlayers.filter(player=>player.team_id===team.id);
      const matchCount=state.adminMatches.filter(match=>match.status==="published"&&(match.home_team_id===team.id||match.away_team_id===team.id)).length;
      return `<article class="admin-team-card"><span class="admin-team-emblem">◈</span><div><h2>${esc(team.name)}</h2><p>${esc(team.short_name||"Équipe")}</p></div><div class="admin-team-meta"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${matchCount}</strong> matchs publiés</span></div><div class="admin-team-actions"><button class="btn btn-outline btn-small" data-open-team="${esc(team.id)}">Voir l'équipe</button><button class="text-btn" data-edit-team="${esc(team.id)}">Modifier</button></div></article>`;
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
    const goals=state.events.filter(event=>event.event_type==="goal"&&state.adminPlayers.find(player=>player.id===event.player_id)?.team_id===id).length;
    profile.innerHTML=`<div class="admin-card-heading"><div><span class="eyebrow">FICHE ÉQUIPE</span><h2>${esc(team.name)}</h2><p>${esc(team.short_name||"")}</p></div><div class="admin-form-actions"><button class="btn btn-outline btn-small" data-edit-team="${esc(team.id)}">Modifier</button><button class="icon-btn" data-back-team-list aria-label="Retour aux équipes">×</button></div></div><div class="admin-inline-stats"><span><strong>${roster.length}</strong> joueurs</span><span><strong>${publishedMatches.length}</strong> matchs publiés</span><span><strong>${goals}</strong> buts marqués</span></div><div class="admin-profile-columns"><section><h3>Effectif</h3>${roster.length?roster.map(player=>`<div class="admin-record"><span><strong>${esc(player.name)}</strong><small>${player.active?"Actif":"Inactif"}${player.number!==null&&player.number!==undefined?" · #"+player.number:""}</small></span><button class="text-btn" data-open-player="${esc(player.id)}">Profil →</button></div>`).join(""):'<div class="empty-state">Aucun joueur dans cette équipe.</div>'}</section><section><h3>Matchs</h3>${matches.length?matches.slice(0,8).map(match=>matchRecordMarkup(match,"Détails")).join(""):'<div class="empty-state">Aucun match enregistré.</div>'}</section></div>`;
    directory.classList.add("hidden");profile.classList.remove("hidden");
  }
  function renderAdminPlayers(){
    const search=$("#admin-player-search").value.trim().toLocaleLowerCase("fr");
    const teamFilter=$("#admin-player-team-filter").value;
    const statusFilter=$("#admin-player-status-filter").value;
    const players=state.adminPlayers.filter(player=>(!search||player.name.toLocaleLowerCase("fr").includes(search))&&(!teamFilter||player.team_id===teamFilter)&&(!statusFilter||(statusFilter==="active")===!!player.active));
    $("#admin-player-list").innerHTML=players.length?players.map(player=>`<tr><td><button class="table-link" data-open-player="${esc(player.id)}">${esc(player.name)}</button></td><td>${esc(teamName(player.team_id))}</td><td>${player.number===null||player.number===undefined?"—":esc(player.number)}</td><td><span class="status-pill ${player.active?"published":"draft"}">${player.active?"Actif":"Inactif"}</span></td><td><button class="text-btn" data-edit-player="${esc(player.id)}">Modifier</button></td></tr>`).join(""):'<tr><td colspan="5"><div class="empty-state">Aucun joueur correspondant.</div></td></tr>';
    if(state.currentPlayerId&&$("#admin-player-profile")&&!$("#admin-player-profile").classList.contains("hidden"))renderPlayerProfile(state.currentPlayerId);
  }
  function renderPlayerProfile(id){
    const player=state.adminPlayers.find(item=>item.id===id);if(!player)return;
    state.currentPlayerId=id;
    const events=state.events.filter(event=>event.player_id===id);
    const goals=events.filter(event=>event.event_type==="goal").length,assists=events.filter(event=>event.event_type==="assist").length;
    const matchIds=new Set(events.map(event=>event.match_id));
    const matches=state.adminMatches.filter(match=>matchIds.has(match.id));
    const profile=$("#admin-player-profile");
    profile.innerHTML=`<div class="admin-card-heading"><div><span class="eyebrow">PROFIL JOUEUR</span><h2>${esc(player.name)}</h2><p>${esc(teamName(player.team_id))}${player.number!==null&&player.number!==undefined?" · #"+esc(player.number):""} · ${player.active?"Actif":"Inactif"}</p></div><div class="admin-form-actions"><button class="btn btn-outline btn-small" data-edit-player="${esc(player.id)}">Modifier</button><button class="icon-btn" data-back-player-list aria-label="Retour aux joueurs">×</button></div></div><div class="admin-inline-stats"><span><strong>${matchIds.size}</strong> matchs avec statistique</span><span><strong>${goals}</strong> buts</span><span><strong>${assists}</strong> passes décisives</span><span><strong>${Number((goals*2+assists*1.5).toFixed(1))}</strong> points</span></div><h3>Historique des performances publiées</h3>${matches.length?matches.slice(0,10).map(match=>{const matchPlayerEvents=events.filter(event=>event.match_id===match.id);const playerGoals=matchPlayerEvents.filter(event=>event.event_type==="goal").length;const playerAssists=matchPlayerEvents.filter(event=>event.event_type==="assist").length;return `<div class="admin-record"><span><strong>${esc(teamName(match.home_team_id))} vs ${esc(teamName(match.away_team_id))}</strong><small>${dateLabel(match.played_at)} · ${playerGoals} but(s) · ${playerAssists} passe(s)</small></span><strong class="admin-record-score">${adminMatchScore(match)}</strong><button class="btn btn-outline btn-small" data-view-match="${esc(match.id)}">Détails</button></div>`;}).join(""):'<div class="empty-state">Aucune statistique publiée pour ce joueur.</div>'}<p class="table-note">Le schéma actuel ne stocke pas la présence des joueurs sans but ou passe décisive.</p>`;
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
    detail.innerHTML=`<div class="admin-card-heading"><div><span class="eyebrow">${match.status==="published"?"MATCH PUBLIÉ":"BROUILLON"}</span><h2>${esc(teamName(match.home_team_id))} <strong>${home} – ${away}</strong> ${esc(teamName(match.away_team_id))}</h2><p>${dateLabel(match.played_at)}${match.venue?" · "+esc(match.venue):""}</p></div><div class="admin-form-actions">${match.status==="draft"?`<button class="btn btn-primary btn-small" data-edit-match="${esc(match.id)}">Reprendre le brouillon</button>`:""}<button class="icon-btn" data-close-history-detail aria-label="Fermer le détail">×</button></div></div>${match.summary?`<p>${esc(match.summary)}</p>`:""}${match.mvp?.name?`<p class="detail-mvp">🏆 Joueur du match : ${esc(match.mvp.name)}</p>`:""}<h3>Événements</h3>${events.length?events.map(event=>`<div class="admin-record"><span><strong>${event.event_type==="goal"?"⚽ But":"🎯 Passe décisive"}</strong><small>${esc(playerName(event.player_id))} · ${esc(teamName(state.adminPlayers.find(player=>player.id===event.player_id)?.team_id))}</small></span></div>`).join(""):'<div class="empty-state">Aucun événement enregistré.</div>'}`;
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
    if(match.status==="draft"){
      matchForm.elements.id.value=match.id;
      matchForm.elements.played_at.value=match.played_at||"";
      matchForm.elements.home_team.value=match.home_team_id;
      matchForm.elements.away_team.value=match.away_team_id;
      matchForm.elements.venue.value=match.venue||"";
      matchForm.elements.summary.value=match.summary||"";
      $("#match-form-title").textContent="Modifier le brouillon";
      matchForm.querySelector('button[type="submit"]').textContent="Enregistrer les modifications";
    }else{
      resetMatchForm();
    }
    $("#event-editor").classList.remove("hidden");
    $("#event-match-label").textContent=`${teamName(match.home_team_id)} vs ${teamName(match.away_team_id)} · ${match.status==="draft"?"Brouillon":"Publié"}`;
    const events=matchEvents(id,state.adminEvents);
    $("#current-events").innerHTML=events.map(event=>`<div class="admin-record"><span>${event.event_type==="goal"?"⚽ But":"🎯 Passe décisive"} — ${esc(playerName(event.player_id))}</span>${match.status==="draft"?`<button class="danger-btn" data-delete-event="${esc(event.id)}">Retirer</button>`:""}</div>`).join("")||'<p class="empty-state">Aucun événement saisi.</p>';
    const [home,away]=scoreFor(match,state.adminEvents);
    $("#record-match-score").textContent=`${home} – ${away}`;
    const teamIds=[match.home_team_id,match.away_team_id];
    $("#event-form select[name=player_id]").innerHTML=state.adminPlayers.filter(player=>player.active&&teamIds.includes(player.team_id)).map(player=>`<option value="${esc(player.id)}">${esc(player.name)} (${esc(teamName(player.team_id))})</option>`).join("");
    $("#event-form").querySelectorAll("select,button").forEach(control=>control.disabled=match.status!=="draft");
    const participants=new Set(events.map(event=>event.player_id));
    const mvp=$("#mvp-player");
    mvp.innerHTML='<option value="">Aucun joueur sélectionné</option>'+state.adminPlayers.filter(player=>participants.has(player.id)).map(player=>`<option value="${esc(player.id)}" ${player.id===match.mvp_player_id?"selected":""}>${esc(player.name)} (${esc(teamName(player.team_id))})</option>`).join("");
    const performance=new Map();
    events.forEach(event=>{
      if(!performance.has(event.player_id))performance.set(event.player_id,{goals:0,assists:0});
      performance.get(event.player_id)[event.event_type==="goal"?"goals":"assists"]++;
    });
    const scored=[...performance].map(([playerId,stats])=>({playerId,score:stats.goals*2+stats.assists*1.5}));
    const highest=Math.max(0,...scored.map(candidate=>candidate.score));
    const candidates=scored.filter(candidate=>candidate.score===highest);
    $("#mvp-suggestion").textContent=candidates.length?`Suggestion (${Number(highest.toFixed(1))} pts) : ${candidates.map(candidate=>playerName(candidate.playerId)).join(" · ")}. Choisissez manuellement le joueur officiel.`:"Aucune suggestion : aucun événement n'est enregistré.";
    mvp.disabled=match.status!=="draft";
    $("#save-mvp").classList.toggle("hidden",match.status!=="draft");
    $("#publish-match").classList.toggle("hidden",match.status!=="draft");
    msg($("#publish-message"),match.status==="published"?"Ce match est déjà publié.":"");
  }
  function resetMatchForm(){
    const form=$("#match-form");
    form.reset();form.elements.id.value="";
    if(state.teams[1])form.elements.away_team.value=state.teams[1].id;
    $("#match-form-title").textContent="Nouveau brouillon";
    form.querySelector('button[type="submit"]').textContent="Créer le brouillon";
    msg($("#match-message"),"");
    $("#event-editor").classList.add("hidden");
    $("#publish-success").classList.add("hidden");
    $("#view-published-match").dataset.match="";
    $("#published-match-link").value="";
    state.currentMatch=null;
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
    const saved=localStorage.getItem("fp-theme"); if(saved)document.documentElement.dataset.theme=saved;
    $("#theme-toggle").addEventListener("click",()=>{const t=document.documentElement.dataset.theme==="dark"?"light":"dark";document.documentElement.dataset.theme=t;localStorage.setItem("fp-theme",t);});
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
      const editTeam=e.target.closest("[data-edit-team]");if(editTeam)editTeamForm(editTeam.dataset.editTeam);
      if(e.target.closest("[data-back-team-list]")){$("#admin-team-profile").classList.add("hidden");$("#admin-team-directory").classList.remove("hidden");}
      const player=e.target.closest("[data-open-player]");if(player){showAdminPage("players");renderPlayerProfile(player.dataset.openPlayer);}
      const editPlayer=e.target.closest("[data-edit-player]");if(editPlayer)editPlayerForm(editPlayer.dataset.editPlayer);
      if(e.target.closest("[data-back-player-list]")){$("#admin-player-profile").classList.add("hidden");$("#admin-player-directory").classList.remove("hidden");}
      const dele=e.target.closest("[data-delete-event]");if(dele)deleteEvent(dele.dataset.deleteEvent);
      const approve=e.target.closest("[data-approve]");if(approve)approveRequest(approve.dataset.approve,approve.dataset.email);
      const revoke=e.target.closest("[data-revoke-admin]");if(revoke)revokeAdmin(revoke.dataset.revokeAdmin);
      if(e.target.closest("[data-close-history-detail]")){$("#admin-history-detail").classList.add("hidden");$("#admin-history-directory").classList.remove("hidden");}
      if(e.target.closest("[data-close-team-form]"))$("#team-form").classList.add("hidden");
      if(e.target.closest("[data-close-player-form]"))$("#player-admin-form").classList.add("hidden");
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
    ["admin-match-team-filter","admin-match-status-filter","admin-match-date-from","admin-match-date-to"].forEach(id=>$("#"+id).addEventListener("change",renderAdminMatchHistory));
    $("#match-form").addEventListener("submit",createMatch);
    $("#event-form").addEventListener("submit",addEvent);
    $("#save-mvp").addEventListener("click",saveMvp);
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
    const result=id?await supabase.from("teams").update(payload).eq("id",id):await supabase.from("teams").insert(payload);
    if(result.error){msg($("#team-message"),friendlyDbError(result.error),"error");return;}
    msg($("#team-message"),"Équipe enregistrée.","success");form.reset();form.classList.add("hidden");await loadAll();toast("Équipe enregistrée.");
  }
  function openPlayerForm(player=null){
    const form=$("#player-admin-form");form.reset();form.elements.id.value=player?.id||"";
    form.elements.name.value=player?.name||"";form.elements.team_id.value=player?.team_id||state.teams[0]?.id||"";
    form.elements.number.value=player?.number??"";form.elements.active.value=player?.active===false?"false":"true";
    $("#player-form-title").textContent=player?"Modifier le joueur":"Ajouter un joueur";
    msg($("#player-message"),"");form.classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"center"});
  }
  function editPlayerForm(id){const player=state.adminPlayers.find(item=>item.id===id);if(player)openPlayerForm(player);}
  async function savePlayer(e){
    e.preventDefault();
    const form=e.currentTarget,fields=new FormData(form),id=String(fields.get("id")||"");
    const payload={name:String(fields.get("name")||"").trim(),team_id:fields.get("team_id"),number:fields.get("number")?Number(fields.get("number")):null,active:fields.get("active")==="true"};
    const result=id?await supabase.from("players").update(payload).eq("id",id):await supabase.from("players").insert(payload);
    if(result.error){msg($("#player-message"),friendlyDbError(result.error),"error");return;}
    msg($("#player-message"),"Joueur enregistré.","success");form.reset();form.classList.add("hidden");await loadAll();toast("Joueur enregistré.");
  }
  async function createMatch(e){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const id=String(f.get("id")||"");
    const home=f.get("home_team"),away=f.get("away_team"),playedAt=f.get("played_at");
    if(!playedAt){msg($("#match-message"),"Indiquez la date du match.","error");return;}
    if(home===away){msg($("#match-message"),"Choisissez deux équipes différentes.","error");return;}
    const payload={played_at:playedAt,home_team_id:home,away_team_id:away,venue:f.get("venue")||null,summary:f.get("summary")||null};
    if(id){
      const {data,error}=await supabase.from("matches").update(payload).eq("id",id).eq("status","draft").select("id").maybeSingle();
      if(error){msg($("#match-message"),friendlyDbError(error),"error");return;}
      if(!data){msg($("#match-message"),"Ce brouillon n'existe plus ou a déjà été publié. Rechargez-le avant de continuer.","error");return;}
      msg($("#match-message"),"Modifications enregistrées.","success");
      await loadAll();
      await openAdminMatch(id,false);
      return;
    }
    const {data,error}=await supabase.from("matches").insert({...payload,status:"draft",created_by:state.user.id}).select("id").single();
    if(error){msg($("#match-message"),friendlyDbError(error),"error");return;}
    msg($("#match-message"),"Brouillon créé. Vous pouvez ajouter les buts et les passes.","success");
    await loadAll();
    await openAdminMatch(data.id,false);
  }
  async function addEvent(e){
    e.preventDefault();
    if(!state.currentMatch)return;
    const f=new FormData(e.currentTarget);
    const teamIds=[state.currentMatch.home_team_id,state.currentMatch.away_team_id];
    const player=state.adminPlayers.find(p=>p.id===f.get("player_id"));
    if(!player||!teamIds.includes(player.team_id)){msg($("#event-message"),"Choisissez un joueur des deux équipes du match.","error");return;}
    const {error}=await supabase.from("match_events").insert({match_id:state.currentMatch.id,player_id:player.id,event_type:f.get("event_type")});
    if(error){msg($("#event-message"),friendlyDbError(error),"error");return;}
    msg($("#event-message"),"Statistique ajoutée.","success");
    await loadAll();
    await openAdminMatch(state.currentMatch.id,false);
  }
  async function deleteEvent(id){
    const matchId=state.currentMatch?.id;
    const {error}=await supabase.from("match_events").delete().eq("id",id);
    if(error)toast(friendlyDbError(error));
    else{await loadAll();if(matchId)await openAdminMatch(matchId,false);}
  }
  async function saveMvp(){
    if(!state.currentMatch)return;
    const id=$("#mvp-player").value||null;
    const participantIds=new Set(matchEvents(state.currentMatch.id,state.adminEvents).map(event=>event.player_id));
    if(id&&!participantIds.has(id)){msg($("#publish-message"),"Le Joueur du match doit avoir une statistique enregistrée dans ce match.","error");return;}
    const matchId=state.currentMatch.id;
    const {error}=await supabase.from("matches").update({mvp_player_id:id}).eq("id",matchId);
    if(error){msg($("#publish-message"),friendlyDbError(error),"error");return;}
    msg($("#publish-message"),"Joueur du match enregistré.","success");
    await loadAll();
    await openAdminMatch(matchId,false);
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
    const selectedMvp=$("#mvp-player").value;
    if(selectedMvp&&!matchEvents(match.id,state.adminEvents).some(event=>event.player_id===selectedMvp)){
      msg($("#publish-message"),"Le Joueur du match doit être un participant enregistré.","error");return;
    }
    const {data,error}=await supabase.from("matches").update({status:"published"}).eq("id",match.id).eq("status","draft").select("id").maybeSingle();
    if(error){msg($("#publish-message"),friendlyDbError(error),"error");return;}
    if(!data){msg($("#publish-message"),"Le brouillon a changé depuis son chargement. Rechargez-le avant de continuer.","error");return;}
    const publishedMatch={...match,status:"published"};
    state.adminMatches=state.adminMatches.map(item=>item.id===match.id?publishedMatch:item);
    state.matches=[publishedMatch,...state.matches.filter(item=>item.id!==match.id)];
    state.events=[...state.events.filter(event=>event.match_id!==match.id),...matchEvents(match.id,state.adminEvents)];
    await loadAll();
    const updated=state.adminMatches.find(item=>item.id===match.id)||publishedMatch;
    await openAdminMatch(match.id,false);
    showPublishSuccess(updated);
    msg($("#publish-message"),"Match publié. Le lien peut être partagé.","success");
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