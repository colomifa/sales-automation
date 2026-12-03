import './style.css';

let companies = [];
const app = document.querySelector('#app');

app.innerHTML = `<aside><div class="brand"><b>P</b><span>POSFIX<small>SALES AUTOMATION</small></span></div><div class="label">MENÜ</div><nav><button class="active">▦　Genel Bakış</button><button>▤　Firmalar</button><button>♙　Kişiler</button><button>☑　Onay Kuyruğu</button><button>➤　Kampanyalar</button><button>⚙　Ayarlar</button></nav><footer>●　<b>Güvenli iletişim</b><small>Onaysız gönderim kapalı</small></footer></aside><main><header>Posfix　/　Genel Bakış <span id="db-status">● VERİTABANI KONTROL EDİLİYOR　　PA</span></header><section><div class="eyebrow">SATIŞ OPERASYONLARI</div><h1>Genel Bakış</h1><p>Potansiyel müşterilerinizi keşfedin, değerlendirin ve kontrollü şekilde yönetin.</p><div class="cards"><article><small>Bulunan firma</small><strong id="total-count">—</strong><em>Veritabanı kayıtları</em></article><article><small>Nitelikli firma</small><strong id="qualified-count">—</strong><em>Potansiyel A / B</em></article><article><small>Onay bekleyen</small><strong id="pending-count">—</strong><em>Gönderim öncesi kontrol</em></article><article><small>Günlük hedef</small><strong>100</strong><em>Yeni firma / gün</em></article></div><div class="twocol"><article><h3>Firma keşif hedefi <span class="tag">100 / gün</span></h3><p>Günlük araştırma kapasitesi</p><div class="bar"><i id="goal-bar" style="width:0%"></i></div><small id="goal-count">0 / 100 kayıt</small><div class="notice">◎　<b>Veritabanı bağlantısı aktif</b><br>Firma kayıtları Railway PostgreSQL üzerinde kalıcı olarak saklanır.</div></article><article><h3>İletişim güvenliği</h3><p>Gönderim kontrolü</p><div class="line">E-posta otomatik gönderim <b>Kapalı</b></div><div class="line">WhatsApp otomatik gönderim <b>Kapalı</b></div><div class="line">İnsan onayı <b class="green">Zorunlu</b></div><div class="line">İzin / ret kontrolü <b class="green">Gerekli</b></div></article></div><article class="tablecard"><h3>Firma kayıtları</h3><p>PostgreSQL veritabanından yüklenen kayıtlar</p><div class="filters"><input id="q" placeholder="Firma veya sektör ara..."><select id="seg"><option value="">Tüm segmentler</option><option>B2B</option><option>E-ticaret</option></select></div><table><thead><tr><th>FİRMA</th><th>SEGMENT</th><th>ÖDEME TESPİTİ</th><th>POTANSİYEL</th><th>DURUM</th></tr></thead><tbody id="rows"><tr><td colspan="5">Kayıtlar yükleniyor...</td></tr></tbody></table></article><div class="footnote">KVKK / İYS prensipleri • Demo veriler kurgusaldır • Harici mesaj gönderimi devre dışı</div></section></main>`;

function render() {
  const q = document.querySelector('#q').value.toLocaleLowerCase('tr');
  const segment = document.querySelector('#seg').value;
  const filtered = companies.filter((x) =>
    (x.name + x.sector).toLocaleLowerCase('tr').includes(q) &&
    (!segment || x.segment === segment)
  );
  document.querySelector('#rows').innerHTML = filtered.length
    ? filtered.map((x) => `<tr><td><b>${escapeHtml(x.name)}</b><small>${escapeHtml(x.sector || '')}${x.is_demo ? ' · Demo' : ''}</small></td><td>${escapeHtml(x.segment)}</td><td>${escapeHtml(x.payment)}</td><td><span class="score ${String(x.score).toLowerCase()}">${escapeHtml(x.score)}</span></td><td>${escapeHtml(x.status)}</td></tr>`).join('')
    : '<tr><td colspan="5">Eşleşen firma bulunamadı.</td></tr>';
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function loadDashboard() {
  try {
    const [healthResponse, companiesResponse] = await Promise.all([
      fetch('/api/health'),
      fetch('/api/companies')
    ]);
    if (!healthResponse.ok || !companiesResponse.ok) throw new Error('API bağlantısı kurulamadı');
    const health = await healthResponse.json();
    const data = await companiesResponse.json();
    companies = data.companies || [];
    document.querySelector('#db-status').textContent = '● POSTGRESQL BAĞLI　　PA';
    document.querySelector('#db-status').style.color = '#159b71';
    const qualified = companies.filter((x) => ['A', 'B'].includes(x.score)).length;
    const pending = companies.filter((x) => /bekliyor|inceleme/i.test(x.status)).length;
    document.querySelector('#total-count').textContent = companies.length;
    document.querySelector('#qualified-count').textContent = qualified;
    document.querySelector('#pending-count').textContent = pending;
    document.querySelector('#goal-bar').style.width = Math.min(companies.length, 100) + '%';
    document.querySelector('#goal-count').textContent = Math.min(companies.length, 100) + ' / 100 kayıt';
    render();
  } catch (error) {
    console.error(error);
    document.querySelector('#db-status').textContent = '● VERİTABANI BAĞLANTISI YOK　　PA';
    document.querySelector('#db-status').style.color = '#b45309';
    document.querySelector('#rows').innerHTML = '<tr><td colspan="5">Veritabanına bağlanılamadı. Biraz sonra sayfayı yenileyin.</td></tr>';
  }
}

document.querySelector('#q').addEventListener('input', render);
document.querySelector('#seg').addEventListener('change', render);
loadDashboard();
