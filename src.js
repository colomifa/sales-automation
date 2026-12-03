import './style.css';

let companies = [];
let candidates = [];
let jobs = [];
let activePage = 'discovery';
const app = document.querySelector('#app');

app.innerHTML = `
<aside>
  <div class="brand"><b>P</b><span>POSFIX<small>SALES AUTOMATION</small></span></div>
  <div class="label">SATIŞ YÖNETİMİ</div>
  <nav>
    <button data-page="dashboard">▦　Genel Bakış</button>
    <button data-page="discovery" class="active">⌕　Firma Keşif</button>
    <button data-page="companies">▤　Firma Havuzu</button>
    <button data-page="contacts" disabled>♙　Yetkili Kişiler</button>
    <button data-page="approvals" disabled>☑　Onay Kuyruğu</button>
  </nav>
  <footer>●　<b>Güvenli iletişim</b><small>İzinsiz gönderim kapalı</small></footer>
</aside>
<main>
  <header>Posfix　/　<span id="crumb">Firma Keşif</span><span id="db-status">● BAĞLANTI KONTROL EDİLİYOR　　PA</span></header>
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
</main>`;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function safeUrl(value) {\n  try { const url = new URL(String(value)); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }\n}\nfunction showMessage(id, text, isError=false) {
  const el=document.getElementById(id); el.textContent=text; el.className='form-message '+(isError?'error':'success');
}
function setPage(page) {
  activePage=page;
  document.querySelectorAll('.page').forEach(el=>el.classList.add('hidden'));
  document.getElementById(page+'-page')?.classList.remove('hidden');
  document.querySelectorAll('nav button').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
  document.getElementById('crumb').textContent=page==='discovery'?'Firma Keşif':page==='companies'?'Firma Havuzu':'Genel Bakış';
  if(page==='companies') loadCompanies();
  if(page==='dashboard') loadDashboard();
}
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
async function initialize() {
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
initialize();
