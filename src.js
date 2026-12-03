import './style.css';

let companies = [];
let candidates = [];
let jobs = [];
let activePage = 'companies';
const app = document.querySelector('#app');

app.innerHTML = `
<aside>
  <div class="brand"><b>S</b><span>SATIŞ<small>FİRMA KEŞİF & CRM</small></span></div>
  <div class="label">SATIŞ YÖNETİMİ</div>
  <nav>
    <button data-page="dashboard">▦　Genel Bakış</button>
    <button data-page="discovery">⌕　Firma Keşif</button>
    <button data-page="companies" class="active">▤　Firma Havuzu</button>
    <button data-page="contacts">♙　Yetkili Kişiler</button>
    <button data-page="team">♧　Ekip Üyeleri</button>
    <button data-page="approvals" disabled>☑　Onay Kuyruğu</button>
  </nav>
  <footer>●　<b>Güvenli CRM</b><small><button id="logout-button" class="logout-link">Oturumu kapat</button></small></footer>
</aside>
<main>
  <header>Satış　/　<span id="crumb">Firma Keşif</span><span id="db-status">● BAĞLANTI KONTROL EDİLİYOR　　PA</span></header>
  <section id="dashboard-page" class="page hidden">
    <div class="eyebrow">SATIŞ OPERASYONLARI</div><h1>Genel Bakış</h1>
    <p>Firma keşfi ve potansiyel müşteri yönetimi.</p>
    <div class="cards">
      <article><small>CRM firma sayısı</small><strong id="total-count">—</strong><em>Veritabanı kayıtları</em></article>
      <article><small>Keşif adayları</small><strong id="candidate-count">—</strong><em>İnceleme kuyruğu</em></article>
      <article><small>Onaylanan aday</small><strong id="approved-count">—</strong><em>CRM'e aktarılan</em></article>
      <article><small>Günlük hedef</small><strong>100</strong><em>Yeni firma / gün</em></article>
    </div>
    <article><h3>Keşif çalışma durumu</h3><div id="job-summary" class="muted">Çalışma yükleniyor...</div></article>
  </section>
  <section id="discovery-page" class="page hidden">
    <div class="eyebrow">POTANSİYEL MÜŞTERİ BULMA</div>
    <h1>Firma Keşif</h1>
    <p>Sektör ayrımı olmadan Türkiye'deki farklı alanlardan şirketleri açık kaynaklardan bul. Lusha kontrolü ayrı ve isteğe bağlıdır.</p>
    <article>
      <h3>Karışık şirket keşfi</h3>
      <p>Şirketler Lusha kullanılmadan açık şirket kayıtlarından bulunur ve listeye eklenir.</p>
      <form id="job-form" class="stack">
        <label>Getirilecek firma sayısı<select name="limit"><option value="25">25 firma</option><option value="50" selected>50 firma</option><option value="100">100 firma</option></select></label>
        <button type="submit" class="primary" id="discover-button">Karışık şirketleri bul ve ekle</button>
        <div id="job-message" class="form-message"></div>
      </form>
    </article>
    <article class="tablecard">
      <div class="table-heading"><div><h3>Bulunan firmalar</h3><p>Her firmanın Lusha şirket kaydı ve yetkili arama durumu burada görünür.</p></div><button id="refresh-discovered" class="secondary">Yenile</button></div>
      <div class="table-wrap"><table><thead><tr><th>FİRMA</th><th>SEKTÖR</th><th>ÇALIŞAN</th><th>ÜLKE / ŞEHİR</th><th>LUSHA DURUMU</th><th>İŞLEM</th></tr></thead><tbody id="discovered-rows"><tr><td colspan="6">Henüz firma aranmadı.</td></tr></tbody></table></div>
    </article>
    <article class="tablecard">
      <h3>Keşif planları</h3><div id="jobs-list" class="job-list">Yükleniyor...</div>
    </article>
  </section>
  <section id="companies-page" class="page">
    <div class="eyebrow">CRM</div><h1>Firma Havuzu</h1><p>CRM’de kayıtlı firmalar. Başlangıç listesi ve sonradan eklenen tüm kayıtlar burada görünür.</p>
    <article class="tablecard"><div class="table-heading"><div><b id="company-count">Firmalar yükleniyor…</b></div><button id="refresh-companies" class="secondary">Yenile</button></div><div class="filters"><input id="company-q" placeholder="Firma veya sektör ara..."><select id="company-seg"><option value="">Tüm segmentler</option><option>B2B</option><option>E-ticaret</option></select></div>
      <div class="table-wrap"><table><thead><tr><th>FİRMA</th><th>SEGMENT</th><th>ÖDEME TESPİTİ</th><th>PUAN</th><th>DURUM</th></tr></thead><tbody id="company-rows"></tbody></table></div>
    </article>
  </section>

  <section id="contacts-page" class="page hidden">
    <div class="eyebrow">LUSHA · B2B PROSPECTING</div><h1>Yetkili Kişiler</h1>
    <p>Firma alan adına göre karar vericileri ara. İletişim bilgileri yalnızca sen seçip açtığında kredi kullanılarak alınır.</p>
    <div class="notice warning" id="lusha-notice">Lusha bağlantısı kontrol ediliyor...</div>
    <article><h3>Lusha kişi araması</h3><p>Arama ön izlemelerini incele; e-posta bilgisini açmadan önce seçim yap.</p>
      <form id="lusha-search-form" class="stack">
        <label>Firma alan adı<input name="domain" required placeholder="ornekfirma.com"></label>
        <label>Görev unvanları<input name="titles" placeholder="CFO, Finans Müdürü, Muhasebe Müdürü, Ödeme Müdürü"></label>
        <button type="submit" class="primary">Lusha'da ara</button><div id="lusha-search-message" class="form-message"></div>
      </form>
    </article>
    <article class="tablecard"><div class="table-heading"><div><h3>Arama ön izleme sonuçları</h3><p>Seçilen kişilerin iş e-postasını açma işlemi Lusha kredisi tüketebilir.</p></div><button id="reveal-selected" class="primary" disabled>Seçilenlerin e-postasını aç</button></div>
      <div id="lusha-billing" class="muted"></div>
      <div class="table-wrap"><table><thead><tr><th></th><th>KİŞİ</th><th>ÜNVAN</th><th>FİRMA</th><th>MEVCUT VERİ / KREDİ</th></tr></thead><tbody id="lusha-rows"><tr><td colspan="5">Henüz arama yapılmadı.</td></tr></tbody></table></div>
    </article>
    <article class="tablecard"><h3>CRM'e kaydedilen kişiler</h3><p>İletişim bilgisi açılmış ve CRM'e kaydedilmiş kişiler.</p>
      <div class="table-wrap"><table><thead><tr><th>KİŞİ</th><th>ÜNVAN</th><th>FİRMA</th><th>E-POSTA</th><th>TELEFON</th></tr></thead><tbody id="saved-contact-rows"><tr><td colspan="5">Yükleniyor...</td></tr></tbody></table></div>
    </article>
  </section>

  <section id="team-page" class="page hidden">
    <div class="eyebrow">ERİŞİM YÖNETİMİ</div><h1>Ekip Üyeleri</h1>
    <p>Şirket ekibine e-posta gerektirmeyen, kişiye özel kullanıcı adı ve şifre tanımla.</p>
    <article><h3>Yeni ekip üyesi ekle</h3>
      <form id="team-form" class="stack">
        <label>Kullanıcı adı<input name="username" required minlength="3" maxlength="32" placeholder="ornek: ayse.yilmaz"></label>
        <label>Geçici şifre<input name="password" type="password" required minlength="12" placeholder="En az 12 karakter"></label>
        <button type="submit" class="primary">Ekip üyesi oluştur</button><div id="team-message" class="form-message"></div>
      </form>
    </article>
    <article class="tablecard"><h3>Mevcut kullanıcılar</h3><div class="table-wrap"><table><thead><tr><th>KULLANICI</th><th>ROL</th><th>DURUM</th><th>OLUŞTURULMA</th></tr></thead><tbody id="team-rows"><tr><td colspan="4">Yükleniyor...</td></tr></tbody></table></div></article>
  </section>
</main>`;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function safeUrl(value) {
  try { const url = new URL(String(value)); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }
}
function showMessage(id, text, isError=false) {
  const el=document.getElementById(id); el.textContent=text; el.className='form-message '+(isError?'error':'success');
}
function setPage(page) {
  activePage=page;
  document.querySelectorAll('.page').forEach(el=>el.classList.add('hidden'));
  document.getElementById(page+'-page')?.classList.remove('hidden');
  document.querySelectorAll('nav button').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
  document.getElementById('crumb').textContent=page==='discovery'?'Firma Keşif':page==='companies'?'Firma Havuzu':page==='contacts'?'Yetkili Kişiler':page==='team'?'Ekip Üyeleri':'Genel Bakış';
  if(page==='companies') loadCompanies();
  if(page==='discovery') { loadDiscovered().catch(()=>{}); }
  if(page==='contacts') { checkLusha(); loadSavedContacts(); }
  if(page==='team') loadTeam();
  if(page==='dashboard') loadDashboard();
}
document.getElementById('logout-button').addEventListener('click',async()=>{await api('/api/auth/logout',{method:'POST',body:'{}'}).catch(()=>{});window.location.reload();});
document.querySelectorAll('nav button[data-page]').forEach(button=>button.addEventListener('click',()=>setPage(button.dataset.page)));

async function api(url, options={}) {
  const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error||'İşlem tamamlanamadı.');
  return data;
}
async function loadCandidates() {
  const data=await api('/api/discovery/candidates?status=pending');
  candidates=data.candidates||[];
  document.getElementById('candidate-rows').innerHTML=candidates.length?candidates.map(x=>`
    <tr><td><b>${esc(x.company_name)}</b><small>${esc(x.website||x.sector||'')}</small></td><td>${esc(x.segment)}</td>
    <td>${esc(x.payment_evidence||'Henüz doğrulanmadı')}</td>
    <td>${safeUrl(x.source_url)?'<a href="'+esc(safeUrl(x.source_url))+'" target="_blank" rel="noopener noreferrer">Kaynağı aç</a>':'—'}</td>
    <td><span class="score ${esc(x.fit_score.toLowerCase())}">${esc(x.fit_score)}</span></td>
    <td><button class="tiny approve" data-approve="${x.id}">CRM'e aktar</button> <button class="tiny reject" data-reject="${x.id}">Reddet</button></td></tr>`).join(''):'<tr><td colspan="6">Bekleyen aday yok. Bir aday ekleyebilir veya keşif kaynağı entegrasyonunu bekleyebilirsin.</td></tr>';
  document.querySelectorAll('[data-approve]').forEach(b=>b.addEventListener('click',()=>reviewCandidate(b.dataset.approve,'approve')));
  document.querySelectorAll('[data-reject]').forEach(b=>b.addEventListener('click',()=>reviewCandidate(b.dataset.reject,'reject')));
}
async function reviewCandidate(id, action) {
  try {
    await api('/api/discovery/candidates/'+id+'/'+action,{method:'POST',body:'{}'});
    await loadCandidates();
    await loadJobs();
    if(action==='approve') showMessage('candidate-message','Aday firma CRM havuzuna aktarıldı.');
  } catch(e) { showMessage('candidate-message',e.message,true); }
}
async function loadJobs() {
  const data=await api('/api/discovery/jobs'); jobs=data.jobs||[];
  document.getElementById('jobs-list').innerHTML=jobs.length?jobs.map(j=>`
    <div class="job-row"><div><b>${esc(j.title)}</b><small>${j.target_segment==='both'?'B2B + E-ticaret':esc(j.target_segment)} · Günlük hedef: ${j.daily_target}</small></div><span class="status-pill">Taslak · Kaynak bekliyor</span></div>`).join(''):'Henüz keşif planı kaydedilmedi.';
}
async function loadCompanies() {
  const tbody=document.getElementById('company-rows');
  try {
    const data=await api('/api/companies');
    companies=data.companies||[];
    renderCompanies();
    const count=document.getElementById('company-count');
    if(count) count.textContent=companies.length+' firma kayıtlı';
  } catch(error) {
    companies=[];
    if(tbody) tbody.innerHTML='<tr><td colspan="5">Firmalar yüklenemedi: '+esc(error.message)+'</td></tr>';
    const count=document.getElementById('company-count');
    if(count) count.textContent='Firma listesi alınamadı';
  }
}
document.getElementById('refresh-companies').addEventListener('click',loadCompanies);
function renderCompanies() {
  const q=document.getElementById('company-q').value.toLocaleLowerCase('tr');
  const seg=document.getElementById('company-seg').value;
  const rows=companies.filter(x=>(x.name+x.sector).toLocaleLowerCase('tr').includes(q)&&(!seg||x.segment===seg));
  document.getElementById('company-rows').innerHTML=rows.length?rows.map(x=>`<tr class="company-row"><td data-label="Firma"><b>${esc(x.name)}</b><small>${x.is_demo?'Demo kayıt':''}</small></td><td data-label="Segment">${esc(x.segment)}</td><td data-label="Ödeme tespiti">${esc(x.payment)}</td><td data-label="Puan">${esc(x.score)}</td><td data-label="Durum">${esc(x.status)}</td></tr>`).join(''):'<tr><td colspan="5">Firma kaydı bulunamadı.</td></tr>';
}
document.getElementById('company-q').addEventListener('input',renderCompanies);
document.getElementById('company-seg').addEventListener('change',renderCompanies);


async function loadDiscovered() {
  const data=await api('/api/discovery/companies');
  const rows=data.companies||[];
  document.getElementById('discovered-rows').innerHTML=rows.length?rows.map(x=>`<tr>
    <td><b>${esc(x.name)}</b><small>${x.domain?'<a href="https://'+esc(x.domain)+'" target="_blank" rel="noopener noreferrer">'+esc(x.domain)+'</a>':'Alan adı yok'}</small></td>
    <td>${esc(x.industry||x.search_sector||'—')}</td>
    <td>${esc(x.employee_count??'—')}</td>
    <td>${esc([x.city,x.country].filter(Boolean).join(', ')||'—')}</td>
    <td><span class="status-pill">${x.lusha_status==='found'?'Var':x.lusha_status==='not_found'?'Yok':x.lusha_status==='not_checkable'?'Kontrol edilemedi':'Bekliyor'}</span></td>
    <td><button class="tiny approve" data-lusha-check="${x.id}">Lusha'da kontrol et</button> <button class="tiny" data-lusha-domain="${esc(x.domain||'')}">${x.domain?'Yetkilileri sorgula':'Alan adı yok'}</button></td>
  </tr>`).join(''):'<tr><td colspan="6">Bu aramada firma bulunamadı.</td></tr>';
  document.querySelectorAll('[data-lusha-check]').forEach(b=>b.addEventListener('click',async()=>{
    b.disabled=true; const old=b.textContent; b.textContent='Kontrol ediliyor...';
    try { const result=await api('/api/discovery/companies/'+b.dataset.lushaCheck+'/lusha-check',{method:'POST',body:'{}'}); showMessage('job-message',result.status==='found'?'Şirket Lusha’da bulundu. Kullanılan kredi: '+result.credits:'Lusha kontrolü tamamlandı. Sonuç: '+(result.status==='not_found'?'Bulunamadı':'Kontrol edilemedi')); await loadDiscovered(); }
    catch(err){showMessage('job-message',err.message,true);b.disabled=false;b.textContent=old;}
  }));
  document.querySelectorAll('[data-lusha-domain]').forEach(b=>b.addEventListener('click',()=>{
    if(!b.dataset.lushaDomain) return;
    setPage('contacts');
    document.querySelector('#lusha-search-form [name="domain"]').value=b.dataset.lushaDomain;
    document.querySelector('#lusha-search-form').requestSubmit();
  }));
}
document.getElementById('job-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const form=new FormData(e.currentTarget);
  const body={limit:Number(form.get('limit'))};
  const button=document.getElementById('discover-button'); button.disabled=true; button.textContent='Şirketler bulunuyor...';
  showMessage('job-message','Açık şirket kayıtları taranıyor. Bu aşamada Lusha kullanılmaz.');
  try {
    const data=await api('/api/discovery/search',{method:'POST',body:JSON.stringify(body)});
    showMessage('job-message',data.count+' yeni şirket eklendi. Kaynak: '+data.source+'. Lusha kredisi kullanılmadı.');
    await loadDiscovered(); await loadJobs();
  } catch(err) { showMessage('job-message',err.message,true); }
  finally { button.disabled=false; button.textContent='Karışık şirketleri bul ve ekle'; }
});
document.getElementById('refresh-discovered').addEventListener('click',()=>loadDiscovered().catch(e=>showMessage('job-message',e.message,true)));

async function loadDashboard() {
  const [co,ca,approved,j]=await Promise.all([
    api('/api/companies'),api('/api/discovery/candidates?status=pending'),
    api('/api/discovery/candidates?status=approved'),api('/api/discovery/jobs')
  ]);
  document.getElementById('total-count').textContent=co.companies.length;
  document.getElementById('candidate-count').textContent=ca.candidates.length;
  document.getElementById('approved-count').textContent=approved.candidates.length;
  document.getElementById('job-summary').textContent=j.jobs.length?j.jobs[0].title+' · Günlük '+j.jobs[0].daily_target+' firma hedefi':'Henüz keşif planı yok.';
}

let lushaResults = [];
async function checkLusha() {
  try { const data=await api('/api/lusha/status'); document.getElementById('lusha-notice').textContent=data.configured?'Lusha API anahtarı sunucuda tanımlı. API yetkisi ilk aramada doğrulanacak.':'Lusha API anahtarı tanımlı değil.'; }
  catch(e) { document.getElementById('lusha-notice').textContent=e.message; }
}
function dataPoints(row) {
  const reveal=Array.isArray(row.canReveal)?row.canReveal:[];
  return reveal.map(x=>esc(x.field)+' · '+Number(x.credits||0)+' kredi').join(' / ') || (Array.isArray(row.has)?row.has.map(esc).join(', '):'Ön izleme');
}
async function loadSavedContacts() {
  try {
    const data=await api('/api/contacts');
    document.getElementById('saved-contact-rows').innerHTML=(data.contacts||[]).length?data.contacts.map(c=>'<tr><td><b>'+esc(c.full_name||'İsimsiz kişi')+'</b></td><td>'+esc(c.job_title||'—')+'</td><td>'+esc(c.company_name||'—')+'</td><td>'+esc(c.email||'—')+'</td><td>'+esc(c.phone||'—')+'</td></tr>').join(''):'<tr><td colspan="5">Henüz kaydedilmiş kişi yok.</td></tr>';
  } catch(e) { document.getElementById('saved-contact-rows').innerHTML='<tr><td colspan="5">'+esc(e.message)+'</td></tr>'; }
}
document.getElementById('lusha-search-form').addEventListener('submit',async e=>{
  e.preventDefault(); const form=new FormData(e.currentTarget);
  const titles=String(form.get('titles')||'').split(',').map(x=>x.trim()).filter(Boolean);
  showMessage('lusha-search-message','Lusha aranıyor...');
  try {
    const data=await api('/api/lusha/search',{method:'POST',body:JSON.stringify({domain:form.get('domain'),titles})});
    lushaResults=data.results||[];
    document.getElementById('lusha-billing').textContent=data.billing?'Arama kredisi: '+(data.billing.creditsCharged??'—')+' · Sonuç: '+lushaResults.length:'Sonuç: '+lushaResults.length;
    document.getElementById('lusha-rows').innerHTML=lushaResults.length?lushaResults.map((x,i)=>'<tr><td><input type="checkbox" class="lusha-select" data-index="'+i+'" '+(x.id?'':'disabled')+'></td><td><b>'+esc([x.firstName,x.lastName].filter(Boolean).join(' ')||x.fullName||'İsim ön izlemesi yok')+'</b><small>'+esc(x.location?.city||x.location?.country||'')+'</small></td><td>'+esc(x.jobTitle?.title||x.jobTitle||'—')+'</td><td>'+esc(x.company?.name||x.companyName||form.get('domain'))+'</td><td>'+dataPoints(x)+'</td></tr>').join(''):'<tr><td colspan="5">Lusha bu filtrelerle sonuç döndürmedi.</td></tr>';
    document.getElementById('reveal-selected').disabled=!lushaResults.some(x=>x.id);
    showMessage('lusha-search-message','Arama tamamlandı. İletişim bilgilerini açmak için kişileri seç.');
    document.querySelectorAll('.lusha-select').forEach(el=>el.addEventListener('change',()=>{document.getElementById('reveal-selected').disabled=!document.querySelectorAll('.lusha-select:checked').length;}));
  } catch(err) { lushaResults=[]; showMessage('lusha-search-message',err.message,true); document.getElementById('lusha-rows').innerHTML='<tr><td colspan="5">'+esc(err.message)+'</td></tr>'; }
});
document.getElementById('reveal-selected').addEventListener('click',async()=>{
  const ids=[...document.querySelectorAll('.lusha-select:checked')].map(el=>lushaResults[Number(el.dataset.index)]?.id).filter(Boolean);
  if(!ids.length) return;
  if(!confirm(ids.length+' kişinin iş e-postası açılacak. Lusha planınıza göre kredi kullanılabilir. Devam edilsin mi?')) return;
  const button=document.getElementById('reveal-selected'); button.disabled=true; button.textContent='Açılıyor...';
  try {
    const data=await api('/api/lusha/reveal',{method:'POST',body:JSON.stringify({ids,reveal:['emails']})});
    document.getElementById('lusha-billing').textContent='Açılan kişi: '+data.saved+' · Kullanılan kredi: '+(data.billing?.creditsCharged??'Lusha yanıtında belirtilmedi');
    showMessage('lusha-search-message',data.saved+' kişi CRM\'e kaydedildi.'); await loadSavedContacts();
  } catch(err) { showMessage('lusha-search-message',err.message,true); }
  finally { button.disabled=false; button.textContent='Seçilenlerin e-postasını aç'; }
});


async function loadTeam() {
  try {
    const data=await api('/api/users');
    document.getElementById('team-rows').innerHTML=(data.users||[]).map(u=>'<tr><td><b>'+esc(u.username)+'</b></td><td>'+esc(u.role==='admin'?'Yönetici':'Ekip üyesi')+'</td><td>'+esc(u.active?'Aktif':'Pasif')+'</td><td>'+new Date(u.created_at).toLocaleDateString('tr-TR')+'</td></tr>').join('');
  } catch(e) { document.getElementById('team-rows').innerHTML='<tr><td colspan="4">'+esc(e.message)+'</td></tr>'; }
}
document.getElementById('team-form').addEventListener('submit',async e=>{
  e.preventDefault(); const body=Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    await api('/api/users',{method:'POST',body:JSON.stringify(body)});
    e.currentTarget.reset(); showMessage('team-message','Ekip üyesi oluşturuldu. Giriş bilgilerini güvenli şekilde kendisine ilet.');
    await loadTeam();
  } catch(err) { showMessage('team-message',err.message,true); }
});

async function initialize() {
  try {
    await api('/api/health');
    document.getElementById('db-status').textContent='● POSTGRESQL BAĞLI';
    document.getElementById('db-status').style.color='#159b71';
    await Promise.all([loadCompanies(),loadJobs()]);
  } catch(e) {
    document.getElementById('db-status').textContent='● VERİTABANI / API HATASI';
    document.getElementById('db-status').style.color='#b45309';
    const tbody=document.getElementById('company-rows');
    if(tbody) tbody.innerHTML='<tr><td colspan="5">Veriler yüklenemedi: '+esc(e.message)+'</td></tr>';
  }
}
const loginMarkup = document.createElement('div');
loginMarkup.id='login-screen';
loginMarkup.innerHTML='<form id="login-form"><div class="login-brand">SATIŞ</div><h1>CRM Girişi</h1><p>Şirket ekibinizin güvenli çalışma alanı</p><label>Kullanıcı adı<input name="username" autocomplete="username" required></label><label>Şifre<input name="password" type="password" autocomplete="current-password" required></label><button class="primary" type="submit">Giriş yap</button><div id="login-error" class="form-message error"></div></form>';
document.body.appendChild(loginMarkup);
document.getElementById('login-form').addEventListener('submit',async e=>{
  e.preventDefault(); const body=Object.fromEntries(new FormData(e.currentTarget).entries());
  const error=document.getElementById('login-error'); error.textContent='Giriş kontrol ediliyor...';
  try { await api('/api/auth/login',{method:'POST',body:JSON.stringify(body)}); loginMarkup.remove(); document.querySelector('aside').style.display=''; document.querySelector('main').style.display=''; await initialize(); }
  catch(err) { error.textContent=err.message; }
});
document.querySelector('aside').style.display='none'; document.querySelector('main').style.display='none';
api('/api/auth/me').then(async()=>{loginMarkup.remove();document.querySelector('aside').style.display='';document.querySelector('main').style.display='';await initialize();}).catch(()=>{});

