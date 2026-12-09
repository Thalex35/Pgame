/* Football Pisale — vanilla JS + Supabase */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const supabase = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const state = {teams:[],players:[],matches:[],events:[],admins:[],currentMatch:null,user:null,role:null};
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateLabel = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'}) : "Date inconnue";
  const msg = (el, text, type="") => { if(!el) return; el.textContent=text; el.className=`form-message ${type}`; };
  const toast = text => { const el=$("#toast"); el.textContent=text; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); };
  const teamName = id => state.teams.find(t=>t.id===id)?.name || "Équipe";
  const playerName = id => state.players.find(p=>p.id===id)?.name || "Joueur";
  const pointsFor = p => p.goals*2 + p.assists*1.5;

  function showView(name){
    $$(".view").forEach(v=>v.classList.remove("active"));
    const view=$(`#${name}-view`); if(view) view.classList.add("active");
    $$(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
    $(".main-nav").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  async function loadAll(){
    if(!supabase){ renderSetupNotice(); return; }
    const [t,p,m,e] = await Promise.all([
      supabase.from("teams").select("*").order("name"),
      supabase.from("players").select("*, teams(name)").eq("active",true).order("name"),
      supabase.from("matches").select("*, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name), mvp:players!matches_mvp_player_id_fkey(name)").eq("status","published").order("played_at",{ascending:false}),
      supabase.from("match_events").select("*")
    ]);
    if(t.error||p.error||m.error||e.error){ console.error(t.error,p.error,m.error,e.error); toast("Impossible de charger les données. Vérifiez le SQL et les politiques RLS."); return; }
    state.teams=t.data||[]; state.players=p.data||[]; state.matches=m.data||[]; state.events=e.data||[];
    renderPublic();
    if(state.user) renderAdminData();
  }
  function renderSetupNotice(){
    $("#recent-matches").innerHTML='<div class="empty-state">Configurez Supabase dans <strong>config.js</strong>, puis exécutez <strong>supabase/schema.sql</strong>.</div>';
    $("#all-matches").innerHTML='<div class="empty-state">Les matchs apparaîtront ici après la configuration de Supabase.</div>';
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
  function matchEvents(matchId){return state.events.filter(e=>e.match_id===matchId);}
  function scoreFor(match){const ev=matchEvents(match.id);return [ev.filter(e=>e.event_type==="goal"&&state.players.find(p=>p.id===e.player_id)?.team_id===match.home_team_id).length,ev.filter(e=>e.event_type==="goal"&&state.players.find(p=>p.id===e.player_id)?.team_id===match.away_team_id).length];}
  function matchMarkup(m){
    const [a,b]=scoreFor(m);
    return `<button class="match-row match-open" data-match="${m.id}"><span class="match-date"><strong>${dateLabel(m.played_at)}</strong>${esc(m.venue||"Match amical")}</span><span class="match-teams">${esc(teamName(m.home_team_id))} <small>vs ${esc(teamName(m.away_team_id))}${m.mvp?.name?` · 🏆 ${esc(m.mvp.name)}`:""}</small></span><span class="match-result">${a} – ${b}</span></button>`;
  }
  function renderPublic(){
    const stats=aggregate(), goals=stats.reduce((n,p)=>n+p.goals,0), assists=stats.reduce((n,p)=>n+p.assists,0);
    $("#stat-matches").textContent=state.matches.length; $("#stat-goals").textContent=goals; $("#stat-assists").textContent=assists; $("#stat-players").textContent=state.players.length;
    $("#last-updated").textContent="Mis à jour : "+new Date().toLocaleDateString("fr-FR");
    $("#recent-matches").innerHTML=state.matches.length?state.matches.slice(0,4).map(matchMarkup).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#all-matches").innerHTML=state.matches.length?state.matches.map(matchMarkup).join(""):'<div class="empty-state">Aucun match publié pour le moment.</div>';
    $("#top-players").innerHTML=stats.length?stats.slice(0,5).map((p,i)=>`<div class="leader-row"><span class="rank-number">${i+1}</span><span class="leader-name">${esc(p.name)}<small>${esc(p.team)} · ${p.goals} buts · ${p.assists} passes</small></span><strong class="leader-score">${pointsFor(p)}</strong></div>`).join(""):'<div class="empty-state">Ajoutez les joueurs et les statistiques pour commencer.</div>';
    $("#all-players").innerHTML=state.players.length?state.players.map(p=>`<article class="player-card"><div class="player-avatar">${esc(p.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("").toUpperCase())}</div><div><strong>${esc(p.name)}</strong><small>${esc(p.teams?.name||teamName(p.team_id))}${p.number!==null&&p.number!==undefined?" · #"+p.number:""}</small></div></article>`).join(""):'<div class="empty-state">Aucun joueur enregistré.</div>';
    $("#ranking-body").innerHTML=stats.length?stats.map((p,i)=>`<tr><td>${i+1}</td><td><strong>${esc(p.name)}</strong>${p.mvp?` 🏆 <small>${p.mvp} POTM</small>`:""}</td><td>${esc(p.team)}</td><td>${p.goals}</td><td>${p.assists}</td><td><strong>${pointsFor(p).toFixed(1).replace(/\.0$/,"")}</strong></td></tr>`).join(""):'<tr><td colspan="6" class="empty-state">Aucune statistique disponible.</td></tr>';
  }
  function openMatch(id){
    const m=state.matches.find(x=>x.id===id); if(!m)return;
    const [a,b]=scoreFor(m), ev=matchEvents(id);
    const goal=ev.filter(e=>e.event_type==="goal"), assists=ev.filter(e=>e.event_type==="assist");
    $("#match-detail").innerHTML=`<article class="match-detail-card"><div class="detail-meta">${dateLabel(m.played_at)}${m.venue?" · "+esc(m.venue):""}</div><div class="detail-score"><span>${esc(teamName(m.home_team_id))}</span><strong>${a} – ${b}</strong><span>${esc(teamName(m.away_team_id))}</span></div>${m.mvp?.name?`<div class="detail-mvp">🏆 JOUEUR DU MATCH : ${esc(m.mvp.name)}</div>`:""}${m.summary?`<p>${esc(m.summary)}</p>`:""}<h3>Statistiques du match</h3><div class="event-list">${goal.map(e=>`<div class="event-chip"><strong>⚽ ${esc(playerName(e.player_id))}</strong><span>But</span></div>`).join("")}${assists.map(e=>`<div class="event-chip"><strong>🎯 ${esc(playerName(e.player_id))}</strong><span>Passe décisive</span></div>`).join("")}</div></article>`;
    showView("match-detail");
    const url=new URL(location.href); url.searchParams.set("match",id); history.pushState({}, "",url);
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
  function updateAdminUI(){
    $("#auth-panel").classList.toggle("hidden",!!state.user);
    $("#admin-panel").classList.toggle("hidden",!state.user);
    $$(".owner-only").forEach(x=>x.classList.toggle("hidden",state.role!=="owner"));
  }
  async function renderAdminData(){
    $("#admin-team-list").innerHTML=state.teams.map(t=>`<div class="admin-record"><strong>${esc(t.name)}</strong><small>Équipe</small></div>`).join("");
    $("#admin-player-list").innerHTML=state.players.map(p=>`<div class="admin-record"><span><strong>${esc(p.name)}</strong><small>${esc(teamName(p.team_id))}</small></span><button class="danger-btn" data-delete-player="${p.id}">Désactiver</button></div>`).join("")||'<p class="muted small">Aucun joueur.</p>';
    $("#admin-match-list").innerHTML=state.matches.slice(0,8).map(m=>`<div class="admin-record"><span><strong>${esc(teamName(m.home_team_id))} vs ${esc(teamName(m.away_team_id))}</strong><small>${dateLabel(m.played_at)}</small></span><button class="btn btn-outline btn-small" data-edit-match="${m.id}">Gérer</button></div>`).join("")||'<p class="muted small">Aucun match publié.</p>';
    const selects=[...$$('#match-form select[name="home_team"], #match-form select[name="away_team"]')];
    selects.forEach(s=>s.innerHTML=state.teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join(""));
    $('#player-form select[name="team_id"]').innerHTML=state.teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("");
    $("#event-form select[name=player_id]").innerHTML=state.players.map(p=>`<option value="${p.id}">${esc(p.name)} (${esc(teamName(p.team_id))})</option>`).join("");
    if(state.role==="owner") loadAccessRequests();
  }
  async function loadAccessRequests(){
    const {data,error}=await supabase.from("access_requests").select("*").eq("status","pending").order("created_at");
    $("#access-requests").innerHTML=error?'<p class="muted small">Impossible de charger les demandes.</p>':(data||[]).map(r=>`<div class="admin-record"><span><strong>${esc(r.email)}</strong><small>Demande du ${new Date(r.created_at).toLocaleDateString("fr-FR")}</small></span><button class="btn btn-primary btn-small" data-approve="${r.id}" data-email="${esc(r.email)}">Approuver</button></div>`).join("")||'<p class="muted small">Aucune demande en attente.</p>';
  }
  async function openAdminMatch(id){
    const m=state.matches.find(x=>x.id===id);if(!m)return;
    state.currentMatch=m;
    $("#event-editor").classList.remove("hidden");
    $("#event-match-label").textContent=`${teamName(m.home_team_id)} vs ${teamName(m.away_team_id)}`;
    const {data}=await supabase.from("match_events").select("*").eq("match_id",id);
    const ev=data||[];
    $("#current-events").innerHTML=ev.map(e=>`<div class="admin-record"><span>${e.event_type==="goal"?"⚽ But":"🎯 Passe"} — ${esc(playerName(e.player_id))}</span><button class="danger-btn" data-delete-event="${e.id}">Retirer</button></div>`).join("")||'<p class="muted small">Aucune statistique saisie.</p>';
    const mvp=$("#mvp-player");mvp.innerHTML='<option value="">Aucun joueur sélectionné</option>'+state.players.map(p=>`<option value="${p.id}" ${p.id===m.mvp_player_id?"selected":""}>${esc(p.name)}</option>`).join("");
  }
  async function init(){
    const saved=localStorage.getItem("fp-theme"); if(saved)document.documentElement.dataset.theme=saved;
    $("#theme-toggle").addEventListener("click",()=>{const t=document.documentElement.dataset.theme==="dark"?"light":"dark";document.documentElement.dataset.theme=t;localStorage.setItem("fp-theme",t);});
    $("#mobile-menu").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
    $$(".nav-link").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
    $$("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
    $("#admin-open").addEventListener("click",()=>$("#admin-modal").classList.remove("hidden"));
    $$("[data-close-modal]").forEach(b=>b.addEventListener("click",()=>$("#admin-modal").classList.add("hidden")));
    document.addEventListener("click",e=>{
      const match=e.target.closest("[data-match]");if(match)openMatch(match.dataset.match);
      const edit=e.target.closest("[data-edit-match]");if(edit)openAdminMatch(edit.dataset.editMatch);
      const delp=e.target.closest("[data-delete-player]");if(delp)deletePlayer(delp.dataset.deletePlayer);
      const dele=e.target.closest("[data-delete-event]");if(dele)deleteEvent(dele.dataset.deleteEvent);
      const approve=e.target.closest("[data-approve]");if(approve)approveRequest(approve.dataset.approve,approve.dataset.email);
    });
    $$(".admin-tab").forEach(b=>b.addEventListener("click",()=>{$$(".admin-tab").forEach(x=>x.classList.toggle("active",x===b));$$(".admin-section").forEach(x=>x.classList.add("hidden"));$("#admin-"+b.dataset.adminTab).classList.remove("hidden");}));
    $("#login-form").addEventListener("submit",login);
    $("#access-form").addEventListener("submit",requestAccess);
    $("#logout-btn").addEventListener("click",async()=>{await supabase.auth.signOut();state.user=null;state.role=null;updateAdminUI();toast("Déconnexion réussie.");});
    $("#player-form").addEventListener("submit",createPlayer);
    $("#match-form").addEventListener("submit",createMatch);
    $("#event-form").addEventListener("submit",addEvent);
    $("#save-mvp").addEventListener("click",saveMvp);
    $("#publish-match").addEventListener("click",publishMatch);
    if(!supabase){renderSetupNotice();return;}
    await refreshUser(); await loadAll();
    supabase.auth.onAuthStateChange(async()=>{await refreshUser();await loadAll();});
    const matchId=new URLSearchParams(location.search).get("match");if(matchId)setTimeout(()=>openMatch(matchId),500);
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
    msg($("#login-message"),"Connexion en cours…");
    const {error}=await supabase.auth.signInWithPassword({email,password});
    button.disabled=false;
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
      msg($("#login-message"),"Connexion réussie.","success");
      await loadAll();
      toast(state.role==="owner"
        ?"Connexion réussie. Compte propriétaire."
        :"Connexion réussie. Compte administrateur.");
    }
  }
  async function requestAccess(e){e.preventDefault();const email=new FormData(e.currentTarget).get("email").trim().toLowerCase();const {error}=await supabase.from("access_requests").insert({email,status:"pending"});msg($("#access-message"),error?error.message:"Demande envoyée. Le propriétaire doit l'approuver.",error?"error":"success");}
  async function createPlayer(e){e.preventDefault();const f=new FormData(e.currentTarget);const payload={name:f.get("name").trim(),team_id:f.get("team_id"),number:f.get("number")?Number(f.get("number")):null};const {error}=await supabase.from("players").insert(payload);msg($("#player-message"),error?error.message:"Joueur ajouté.",error?"error":"success");if(!error){e.currentTarget.reset();await loadAll();}}
  async function createMatch(e){e.preventDefault();const f=new FormData(e.currentTarget);if(f.get("home_team")===f.get("away_team")){msg($("#match-message"),"Choisissez deux équipes différentes.","error");return;}const {data,error}=await supabase.from("matches").insert({played_at:f.get("played_at"),home_team_id:f.get("home_team"),away_team_id:f.get("away_team"),venue:f.get("venue")||null,summary:f.get("summary")||null,status:"draft",created_by:state.user.id}).select().single();msg($("#match-message"),error?error.message:"Match créé. Ajoutez les buts et passes décisives.",error?"error":"success");if(!error){await loadAll();state.currentMatch=data;$("#event-editor").classList.remove("hidden");$("#event-match-label").textContent=`${teamName(data.home_team_id)} vs ${teamName(data.away_team_id)}`;$("#mvp-player").innerHTML='<option value="">Aucun joueur sélectionné</option>'+state.players.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");}}
  async function addEvent(e){e.preventDefault();if(!state.currentMatch)return;const f=new FormData(e.currentTarget);const {error}=await supabase.from("match_events").insert({match_id:state.currentMatch.id,player_id:f.get("player_id"),event_type:f.get("event_type")});msg($("#event-message"),error?error.message:"Statistique ajoutée.",error?"error":"success");if(!error){await openAdminMatch(state.currentMatch.id);}}
  async function deleteEvent(id){const {error}=await supabase.from("match_events").delete().eq("id",id);if(error)toast(error.message);else{await loadAll();if(state.currentMatch)await openAdminMatch(state.currentMatch.id);}}
  async function deletePlayer(id){if(!confirm("Désactiver ce joueur ?"))return;const {error}=await supabase.from("players").update({active:false}).eq("id",id);if(error)toast(error.message);else{toast("Joueur désactivé.");await loadAll();}}
  async function saveMvp(){if(!state.currentMatch)return;const id=$("#mvp-player").value||null;const {error}=await supabase.from("matches").update({mvp_player_id:id}).eq("id",state.currentMatch.id);msg($("#publish-message"),error?error.message:"Joueur du match enregistré.",error?"error":"success");if(!error){await loadAll();state.currentMatch=state.matches.find(m=>m.id===state.currentMatch.id)||state.currentMatch;}}
  async function publishMatch(){if(!state.currentMatch)return;const {error}=await supabase.from("matches").update({status:"published"}).eq("id",state.currentMatch.id);msg($("#publish-message"),error?error.message:"Match publié. Le lien peut être partagé.",error?"error":"success");if(!error){await loadAll();const url=new URL(location.href);url.searchParams.set("match",state.currentMatch.id);await navigator.clipboard?.writeText(url.toString()).catch(()=>{});toast("Match publié. Lien copié si le navigateur l'autorise.");}}
  async function approveRequest(id,email){const {data,error}=await supabase.rpc("approve_admin_request",{request_id:id,requested_email:email});if(error)toast(error.message);else{toast("Accès approuvé. L'utilisateur doit créer son compte avec cet e-mail.");await loadAccessRequests();}}
  window.addEventListener("popstate",()=>{const id=new URLSearchParams(location.search).get("match");if(id)openMatch(id);else showView("matches");});
  document.addEventListener("DOMContentLoaded",init);
})();