import './style.css';

let companies = [];
let candidates = [];
let jobs = [];
let activePage = 'discovery';
const app = document.querySelector('#app');

app.innerHTML = `
<aside>
  <div class="brand"><b>S</b><span>SATIŞ<small>FİRMA KEŞİF & CRM</small></span></div>
  <div class="label">SATIŞ YÖNETİMİ</div>
  <nav>
    <button data-page="dashboard">▦　Genel Bakış</button>
    <button data-page="discovery" class="active">⌕　Firma Keşif</button>
    <button data-page="companies">▤　Firma Havuzu</button>
    <button data-page="contacts">♙　Yetkili Kişiler</button>\n    <button data-page="team">♧　Ekip Üyeleri</button>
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
  <section id="discovery-page" class="page">
    <div class="eyebrow">POTANSİYEL MÜŞTERİ BULMA</div>
    <h1>Firma Keşif</h1>
    <p>Türkiye'de hem B2B hem e-ticaret firmalarını tek havuzda araştırmaya hazırlanın.</p>
    <div class="notice warning"><b>Keşif kaynağı henüz bağlanmadı.</b><br>Bu sürüm keşif hedefini ve aday değerlendirme kuyruğunu kaydeder. Otomatik internet taraması, gerçek firma bulma ve ödeme altyapısı doğrulaması bir sonraki entegrasyon adımıdır. Şu an sahte firma sonucu üretilmez.</div>
    <div class="twocol discovery-grid">
      <article>
        <h3>Yeni keşif çalışması</h3><p>Günlük hedefi ve firma segmentini belirle.</p>
        <form id="job-form" class="stack">
          <label>Çalışma adı<input name="title" required value="Türkiye B2B + E-ticaret Firma Keşfi" maxlength="120"></label>
          <label>Hedef segment<select name="target_segment"><option value="both" selected>Her ikisi (B2B + E-ticaret)</option><option value="B2B">Sadece B2B</option><option value="E-ticaret">Sadece e-ticaret</option></select></label>
          <label>Günlük firma hedefi<input name="daily_target" type="number" min="1" max="1000" value="100" required></label>
          <button type="submit" class="primary">Keşif planını kaydet</button>
          <div id="job-message" class="form-message"></div>
        </form>
      </article>
      <article>
        <h3>Aday firma ekle</h3><p>Bulduğun firma ve kanıt bağlantısını kuyruğa al.</p>
        <form id="candidate-form" class="stack">
          <label>Firma adı<input name="company_name" required maxlength="180" placeholder="Örn. Firma unvanı"></label>
          <label>Segment<select name="segment"><option value="B2B">B2B</option><option value="E-ticaret">E-ticaret</option></select></label>
          <label>Web sitesi<input name="website" type="url" placeholder="https://..."></label>
          <label>Sektör<input name="sector" placeholder="Örn. Endüstriyel ürünler"></label>
          <label>Kartla tahsilat / sanal POS kanıtı<input name="payment_evidence" placeholder="Bulunan bilgi veya 'araştırılacak'"></label>
          <label>Kanıt / kaynak URL'si<input name="source_url" type="url" placeholder="https://..."></label>
          <label>Not<textarea name="evidence_note" rows="2" placeholder="Kanıtın nerede bulunduğu, doğrulama notu"></textarea></label>
          <label>İlk potansiyel puanı<select name="fit_score"><option>A</option><option>B</option><option selected>C</option></select></label>
          <button type="submit" class="primary">Adayı kuyruğa ekle</button>
          <div id="candidate-message" class="form-message"></div>
        </form>
      </article>
    </div>
    <article class="tablecard">
      <div class="table-heading"><div><h3>İnceleme bekleyen adaylar</h3><p>Onayladığın adaylar CRM firma havuzuna aktarılır.</p></div><button id="refresh-candidates" class="secondary">Yenile</button></div>
      <div class="table-wrap"><table><thead><tr><th>FİRMA</th><th>SEGMENT</th><th>ÖDEME KANITI</th><th>KAYNAK</th><th>PUAN</th><th>İŞLEM</th></tr></thead><tbody id="candidate-rows"><tr><td colspan="6">Adaylar yükleniyor...</td></tr></tbody></table></div>
    </article>
    <article class="tablecard">
      <h3>Keşif planları</h3><p>Kaydedilen hedefler. Harici arama servisi bağlanana kadar planlar taslak olarak tutulur.</p>
      <div id="jobs-list" class="job-list">Yükleniyor...</div>
    </article>
  </section>
  <section id="companies-page" class="page hidden">
    <div class="eyebrow">CRM</div><h1>Firma Havuzu</h1><p>Keşif kuyruğundan onaylayarak aktardığın firmalar burada tutulur.</p>
    <article class="tablecard"><div class="filters"><input id="company-q" placeholder="Firma veya sektör ara..."><select id="company-seg"><option value="">Tüm segmentler</option><option>B2B</option><option>E-ticaret</option></select></div>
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
  if(page==='contacts') { checkLusha(); loadSavedContacts(); }\n  if(page==='team') loadTeam();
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
  const data=await api('/api/companies'); companies=data.companies||[]; renderCompanies();
}
function renderCompanies() {
  const q=document.getElementById('company-q').value.toLocaleLowerCase('tr');
  const seg=document.getElementById('company-seg').value;
  const rows=companies.filter(x=>(x.name+x.sector).toLocaleLowerCase('tr').includes(q)&&(!seg||x.segment===seg));
  document.getElementById('company-rows').innerHTML=rows.length?rows.map(x=>`<tr><td><b>${esc(x.name)}</b><small>${x.is_demo?'Demo kayıt':''}</small></td><td>${esc(x.segment)}</td><td>${esc(x.payment)}</td><td>${esc(x.score)}</td><td>${esc(x.status)}</td></tr>`).join(''):'<tr><td colspan="5">Firma kaydı bulunamadı.</td></tr>';
}
document.getElementById('company-q').addEventListener('input',renderCompanies);
document.getElementById('company-seg').addEventListener('change',renderCompanies);
document.getElementById('refresh-candidates').addEventListener('click',()=>loadCandidates().catch(e=>showMessage('candidate-message',e.message,true)));

document.getElementById('job-form').addEventListener('submit',async e=>{
  e.preventDefault(); const form=new FormData(e.currentTarget);
  const body=Object.fromEntries(form.entries()); body.daily_target=Number(body.daily_target);
  try {
    await api('/api/discovery/jobs',{method:'POST',body:JSON.stringify(body)});
    showMessage('job-message','Keşif planı veritabanına kaydedildi. Otomatik tarama servisi henüz bağlı değil.');
    await loadJobs();
  } catch(err) { showMessage('job-message',err.message,true); }
});
document.getElementById('candidate-form').addEventListener('submit',async e=>{
  e.preventDefault(); const body=Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    await api('/api/discovery/candidates',{method:'POST',body:JSON.stringify(body)});
    e.currentTarget.reset(); showMessage('candidate-message','Aday firma inceleme kuyruğuna kaydedildi.');
    await loadCandidates();
  } catch(err) { showMessage('candidate-message',err.message,true); }
});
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
\nasync function initialize() {
  try {
    await api('/api/health');
    document.getElementById('db-status').textContent='● POSTGRESQL BAĞLI　　PA';
    document.getElementById('db-status').style.color='#159b71';
    await Promise.all([loadCandidates(),loadJobs()]);
  } catch(e) {
    document.getElementById('db-status').textContent='● VERİTABANI BAĞLANTISI YOK';
    document.getElementById('db-status').style.color='#b45309';
    document.getElementById('candidate-rows').innerHTML='<tr><td colspan="6">Veritabanı bağlantısı kurulamadı.</td></tr>';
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

