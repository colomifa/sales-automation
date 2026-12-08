import './style.css';
import * as XLSX from 'xlsx';

const app = document.querySelector('#app');
let user = null, lists = [], templates = [], activeList = null, contacts = [], selected = new Set();
let page = 'lists';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api = async (url, options={}) => {
  const r = await fetch('/api'+url, {...options, headers:{'Content-Type':'application/json',...(options.headers||{})}});
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(data.error || 'İşlem başarısız.');
  return data;
};
const notify = msg => { const el=document.querySelector('#toast'); if(el){el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),3000);} };
const field = (name, label, type='text', value='') => '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'"></label>';
const shell = content => {
  app.innerHTML = '<aside><div class="brand"><b>S</b><span>MERCEK<small>MÜŞTERİ İLETİŞİM</small></span></div><div class="label">ÇALIŞMA ALANI</div><nav>'+
  '<button data-page="lists" class="'+(page==='lists'?'active':'')+'">▤　Listelerim</button>'+
  '<button data-page="templates" class="'+(page==='templates'?'active':'')+'">✉　Mesaj şablonları</button>'+
  '<button data-page="smtp" class="'+(page==='smtp'?'active':'')+'">⚙　E-posta ayarları</button>'+
  '<button data-page="inbox" class="'+(page==='inbox'?'active':'')+'">✉　Gelen kutusu</button>'+
  '<button data-page="logs" class="'+(page==='logs'?'active':'')+'">◷　Gönderim geçmişi</button></nav>'+
  '<footer>●　<b>Güvenli oturum</b><small>'+esc(user?.username||'')+' · <button id="logout">Çıkış yap</button></small></footer></aside>'+
  '<main><header>MERCEK　/　'+({lists:'Listelerim',templates:'Mesaj şablonları',smtp:'E-posta ayarları',inbox:'Gelen kutusu',logs:'Gönderim geçmişi'}[page]||'CRM')+'<span>● HESAP BAĞLI</span></header><section>'+content+'</section></main><div id="toast"></div>';
  app.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page=b.dataset.page;render();});
  const logout=app.querySelector('#logout'); if(logout)logout.onclick=async()=>{await api('/auth/logout',{method:'POST'});login();};
};
const login = () => {
  app.innerHTML='<div class="login-wrap"><form id="login-form" class="login-card"><div class="brand"><b>S</b><span>MERCEK<small>MÜŞTERİ İLETİŞİM</small></span></div><h1>Tekrar hoş geldiniz</h1><p>Devam etmek için hesabınıza giriş yapın.</p>'+field('username','Kullanıcı adı')+field('password','Şifre','password')+'<button class="primary">Giriş yap</button><div id="login-error" class="error"></div></form></div>';
  app.querySelector('#login-form').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target);try{const r=await api('/auth/login',{method:'POST',body:JSON.stringify({username:fd.get('username'),password:fd.get('password')})});user=r.user;render();}catch(err){app.querySelector('#login-error').textContent=err.message;}};
};
const render = async () => {
  try { const [l,t]=await Promise.all([api('/lists'),api('/templates')]);lists=l.lists;templates=t.templates; } catch(e){notify(e.message);}
  if(page==='lists') renderLists();
  else if(page==='templates') renderTemplates();
  else if(page==='smtp') renderSmtp();
  else if(page==='inbox') renderInbox();
  else renderLogs();
};
const renderLists = () => {
  let content='<div class="eyebrow">İLETİŞİM VERİTABANI</div><h1>Listelerim</h1><p>Her dosya ayrı bir liste olarak saklanır. Listeler birbirine karışmaz.</p>'+
  '<div class="panel import-panel"><div><h2>Yeni liste yükle</h2><p>Excel veya CSV dosyanı seç. Dosyadaki her satır ayrı kişi olarak içe aktarılır.</p></div><div class="import-controls"><input id="list-name" placeholder="Liste adı (ör. Aralık OSB firmaları)"><label class="file-picker" for="file"><span id="file-label">Dosya ekle (Excel / CSV)</span><input id="file" type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"></label><button id="import" class="primary">Listeyi içe aktar</button></div></div>'+
  '<div class="section-head"><h2>Kayıtlı listeler <span class="count">'+lists.length+'</span></h2></div>';
  if(!lists.length) content+='<div class="empty">Henüz liste yok. İlk Excel veya CSV dosyanı yükleyerek başlayabilirsin.</div>';
  content+='<div class="list-grid">'+lists.map(l=>'<article class="list-card"><div class="list-icon">▤</div><h3>'+esc(l.name)+'</h3><p>'+esc(l.source_filename||'Dosya')+'</p><div class="list-meta"><b>'+l.total_rows+'</b> kişi <span>'+new Date(l.imported_at).toLocaleDateString('tr-TR')+'</span></div><div class="actions"><button data-open="'+l.id+'" class="primary">Listeyi aç</button><button data-delete="'+l.id+'" class="danger">Sil</button></div></article>').join('')+'</div>';
  if(activeList) content+='<div class="panel contacts-panel"><div class="section-head"><div><div class="eyebrow">LİSTE DETAYI</div><h2>'+esc(activeList.name)+'</h2></div><button id="close-list">Kapat</button></div><form id="manual-contact-form" class="manual-contact-form"><h3>Manuel kişi ekle</h3><div class="manual-contact-grid"><label>Ad<input name="first_name" maxlength="100" placeholder="Ad"></label><label>Soyad<input name="last_name" maxlength="100" placeholder="Soyad"></label><label>Firma<input name="company" maxlength="200" placeholder="Firma adı"></label><label>E-posta<input name="email" type="email" maxlength="254" placeholder="ornek@firma.com"></label><label>Telefon<input name="phone" type="tel" maxlength="40" placeholder="+90 5xx xxx xx xx"></label><button class="primary" type="submit">Kişiyi kaydet</button></div></form><div class="toolbar"><span>'+contacts.length+' kişi</span><select id="template-select"><option value="">WhatsApp şablonu seç</option>'+templates.filter(t=>t.channel==='whatsapp').map(t=>'<option value="'+t.id+'">'+esc(t.name)+'</option>').join('')+'</select><button id="wa-selected">WhatsApp mesajlarını aç</button><select id="email-template"><option value="">E-posta şablonu seç</option>'+templates.filter(t=>t.channel==='email').map(t=>'<option value="'+t.id+'">'+esc(t.name)+'</option>').join('')+'</select><button id="send-email" class="primary">Seçililere e-posta gönder</button></div><div class="table-wrap"><table><thead><tr><th><input id="select-all" type="checkbox"></th><th>Ad Soyad</th><th>Firma</th><th>E-posta</th><th>Telefon</th><th>WhatsApp</th></tr></thead><tbody>'+contacts.map(c=>'<tr><td><input type="checkbox" data-contact="'+c.id+'" '+(selected.has(c.id)?'checked':'')+'></td><td>'+esc((c.first_name+' '+c.last_name).trim())+'</td><td>'+esc(c.company)+'</td><td>'+esc(c.email)+'</td><td>'+esc(c.phone)+'</td><td><button data-wa="'+c.id+'">Mesaj aç</button></td></tr>').join('')+'</tbody></table></div></div>';
  shell(content);
  app.querySelector('#file').onchange=e=>{const f=e.target.files?.[0];app.querySelector('#file-label').textContent=f?f.name:'Dosya ekle (Excel / CSV)';};
  app.querySelector('#import').onclick=importFile;
  app.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{
    const l=lists.find(x=>String(x.id)===String(b.dataset.open));
    if(!l)return notify('Liste bulunamadı. Sayfayı yenileyip tekrar deneyin.');
    b.disabled=true;
    try{
      const result=await api('/lists/'+l.id+'/contacts');
      activeList=l;
      selected.clear();
      contacts=Array.isArray(result.contacts)?result.contacts:[];
      renderLists();
    }catch(error){
      b.disabled=false;
      notify('Liste açılamadı: '+error.message);
    }
  });
  app.querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{if(confirm('Bu liste ve içindeki kişiler silinsin mi?')){await api('/lists/'+b.dataset.delete,{method:'DELETE'});if(activeList?.id===Number(b.dataset.delete)){activeList=null;contacts=[];}await render();}});
  const manualForm=app.querySelector('#manual-contact-form');
  if(manualForm)manualForm.onsubmit=async e=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(manualForm));
    if(!data.first_name.trim()&&!data.last_name.trim()&&!data.company.trim()&&!data.email.trim()&&!data.phone.trim())return notify('En az bir iletişim bilgisi gir.');
    if(data.email.trim()&&!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(data.email.trim()))return notify('Geçerli bir e-posta adresi gir.');
    const submit=manualForm.querySelector('button[type=submit]');submit.disabled=true;
    try{await api('/lists/'+activeList.id+'/contacts',{method:'POST',body:JSON.stringify(data)});const result=await api('/lists/'+activeList.id+'/contacts');contacts=Array.isArray(result.contacts)?result.contacts:[];renderLists();notify('Kişi listeye eklendi.');}
    catch(error){submit.disabled=false;notify(error.message);}
  };
  const close=app.querySelector('#close-list');if(close)close.onclick=()=>{activeList=null;contacts=[];renderLists();};
  app.querySelectorAll('[data-contact]').forEach(x=>x.onchange=()=>{const id=Number(x.dataset.contact);x.checked?selected.add(id):selected.delete(id);});
  const all=app.querySelector('#select-all');if(all)all.onchange=()=>{selected=all.checked?new Set(contacts.map(c=>c.id)):new Set();renderLists();};
  app.querySelectorAll('[data-wa]').forEach(b=>b.onclick=()=>openWhatsapp(Number(b.dataset.wa)));
  const wa=app.querySelector('#wa-selected');if(wa)wa.onclick=()=>{if(!selected.size)return notify('Önce kişi seç.');openWhatsapp([...selected][0]);notify('WhatsApp mesajları tek tek açılır; gönder tuşuna sen basarsın.');};
  const em=app.querySelector('#send-email');if(em)em.onclick=sendEmail;
};
const importFile = async () => {
  const file=app.querySelector('#file').files[0],name=app.querySelector('#list-name').value.trim();
  if(!file||!name)return notify('Liste adı ve dosya seçmelisin.');
  try{const data=await file.arrayBuffer(),wb=XLSX.read(data,{type:'array'}),sheet=wb.Sheets[wb.SheetNames[0]],rows=XLSX.utils.sheet_to_json(sheet,{defval:''});if(!rows.length)return notify('Dosyada kayıt bulunamadı.');await api('/lists',{method:'POST',body:JSON.stringify({name,filename:file.name,rows})});activeList=null;await render();notify(rows.length+' kayıt içe aktarıldı.');}
  catch(e){notify(e.message);}
};
const fill = (text,c) => String(text||'').replace(/{{\s*ad\s*}}/gi,c.first_name||'').replace(/{{\s*soyad\s*}}/gi,c.last_name||'').replace(/{{\s*firma\s*}}/gi,c.company||'').replace(/{{\s*telefon\s*}}/gi,c.phone||'').replace(/{{\s*email\s*}}/gi,c.email||'');
const openWhatsapp = id => {const c=contacts.find(x=>x.id===id),tid=Number(app.querySelector('#template-select')?.value),t=templates.find(x=>x.id===tid&&x.channel==='whatsapp');if(!c)return;if(!t)return notify('Önce WhatsApp şablonu seç.');const phone=String(c.phone||'').replace(/\D/g,'').replace(/^0/,'');if(!phone)return notify('Bu kişide telefon numarası yok.');window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(fill(t.body,c)),'_blank','noopener');};
const sendEmail = async () => {
  if (!selected.size) return notify('Önce gönderilecek kişileri seç.');
  const tid = Number(app.querySelector('#email-template')?.value);
  if (!tid) return notify('Önce e-posta şablonu seç.');
  if (!confirm(selected.size + ' kişiye e-posta gönderilsin mi?')) return;
  const button = app.querySelector('#send-email');
  const original = button?.textContent || 'Seçililere e-posta gönder';
  if (button) { button.disabled = true; button.textContent = 'Gönderiliyor…'; }
  try {
    const r = await api('/email/send', { method: 'POST', body: JSON.stringify({ contactIds: [...selected], templateId: tid, listId: activeList?.id }) });
    notify('Gönderim tamamlandı — Başarılı: ' + r.sent + ' · Hatalı: ' + r.failed + ' · Atlanan: ' + r.skipped);
    if (r.failed > 0) notify('Bazı e-postalar gönderilemedi. Ayrıntı için Gönderim geçmişi sayfasını aç.');
  } catch (e) {
    notify(e.message || 'Gönderim sırasında hata oluştu.');
  } finally {
    if (button) { button.disabled = false; button.textContent = original; }
  }
};
const renderTemplates = () => {
  const content='<div class="eyebrow">MESAJ MERKEZİ</div><h1>Mesaj şablonları</h1><p>Şablonlarını e-posta ve WhatsApp için ayrı ayrı kaydet.</p><div class="two-col"><form id="template-form" class="panel"><h2>Yeni şablon</h2><label>Kanal<select name="channel"><option value="email">E-posta</option><option value="whatsapp">WhatsApp</option></select></label>'+field('name','Şablon adı')+'<label>Konu (yalnızca e-posta)<input name="subject"></label><label>Mesaj metni<textarea name="body" rows="8" placeholder="Merhaba {{ad}}, {{firma}} ..."></textarea></label><p class="hint">Değişkenler: {{ad}}, {{soyad}}, {{firma}}, {{email}}, {{telefon}}</p><button class="primary">Şablonu kaydet</button></form><div class="panel"><h2>Kayıtlı şablonlar</h2>'+templates.map(t=>'<div class="template-row"><span class="tag">'+(t.channel==='email'?'E-POSTA':'WHATSAPP')+'</span><b>'+esc(t.name)+'</b><button data-template-delete="'+t.id+'" class="danger">Sil</button><p>'+esc(t.body)+'</p></div>').join('')+'</div></div>';
  shell(content);
  app.querySelector('#template-form').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));try{await api('/templates',{method:'POST',body:JSON.stringify(d)});await render();notify('Şablon kaydedildi.');}catch(err){notify(err.message);}};
  app.querySelectorAll('[data-template-delete]').forEach(b=>b.onclick=async()=>{if(confirm('Şablon silinsin mi?')){await api('/templates/'+b.dataset.templateDelete,{method:'DELETE'});render();}});
};
const renderSmtp = async () => {
  let s={};try{s=await api('/settings/smtp');}catch(e){notify(e.message);}
  const content='<div class="eyebrow">GÖNDERİM ALTYAPISI</div><h1>E-posta ayarları</h1><p>Şirket e-posta hesabının SMTP bilgilerini gir. Parola şifreli saklanır.</p><form id="smtp-form" class="panel smtp-panel"><h2>SMTP sunucusu</h2>'+field('host','SMTP sunucusu','text',s.host||'')+field('port','Port','number',s.port||'587')+'<label>Bağlantı güvenliği<select name="secure"><option value="false" '+(!s.secure?'selected':'')+'>STARTTLS (587 / 25)</option><option value="true" '+(s.secure?'selected':'')+'>SSL/TLS (465)</option></select></label>'+field('user','E-posta kullanıcı adı','text',s.user||'')+field('password','SMTP parolası','password')+'<p class="hint">'+(s.passwordConfigured?'Parola kayıtlı. Değiştirmek istemiyorsan boş bırak.':'Parola henüz kaydedilmedi.')+'</p><div class="smtp-actions"><button class="primary" type="submit">Ayarları kaydet</button><button id="smtp-test" type="button">Bağlantıyı test et</button></div></form>';
  shell(content);
  app.querySelector('#smtp-form').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));d.secure=d.secure==='true';try{await api('/settings/smtp',{method:'POST',body:JSON.stringify(d)});notify('SMTP ayarları kaydedildi.');renderSmtp();}catch(err){notify(err.message);}};
  app.querySelector('#smtp-test').onclick=async()=>{const button=app.querySelector('#smtp-test');button.disabled=true;button.textContent='Test ediliyor…';try{const d=await api('/settings/smtp/test',{method:'POST'});notify(d.message||'SMTP bağlantısı başarılı.');}catch(err){notify(err.message);}finally{button.disabled=false;button.textContent='Bağlantıyı test et';}};
};

const renderInbox = async () => {
  let cfg={}; try{cfg=await api('/settings/imap');}catch(e){notify(e.message);}
  const initialSecure=cfg.secure!==false;
  const initialPort=Number(cfg.port)||(initialSecure?993:143);
  const content='<div class="eyebrow">E-POSTA HESABI</div><h1>Gelen kutusu</h1><p>Yalnızca gelen e-postaları görüntüler. Bu bölümden e-posta gönderilmez.</p><div class="panel smtp-panel"><h2>IMAP bağlantısı</h2><p id="imap-connection-hint" class="hint">Sunucu: '+esc(cfg.host||'pm.paynkolay.com.tr')+' · Port: '+initialPort+' · '+(initialSecure?'SSL/TLS':'STARTTLS')+'</p><form id="imap-form">'+field('host','IMAP sunucusu','text',cfg.host||'pm.paynkolay.com.tr')+field('port','Port','number',initialPort)+'<label>Bağlantı güvenliği<select name="secure"><option value="true" '+(initialSecure?'selected':'')+'>SSL/TLS (993)</option><option value="false" '+(!initialSecure?'selected':'')+'>STARTTLS (143)</option></select></label>'+field('user','E-posta adresi','text',cfg.user||'Tuba.uludag@pm.paynkolay.com.tr')+field('password','E-posta parolası','password')+'<p class="hint">'+(cfg.passwordConfigured?'Parola güvenli biçimde kayıtlı. Değiştirmek istemiyorsan boş bırak.':'Bağlantı için e-posta parolanı gir.')+'</p><div class="smtp-actions"><button class="primary" type="submit">Ayarları kaydet</button><button id="imap-test" type="button">Bağlantıyı test et</button></div></form></div><div class="panel inbox-panel"><div class="section-head"><h2>Gelen e-postalar</h2><button id="inbox-refresh">Yenile</button></div><div id="inbox-list" class="inbox-list">E-postalar yükleniyor…</div><div id="mail-detail" class="mail-detail"></div></div>';
  shell(content);
  const imapForm=app.querySelector('#imap-form');
  const securitySelect=imapForm.querySelector('[name="secure"]');
  const portInput=imapForm.querySelector('[name="port"]');
  const updateImapPort=()=>{const secure=securitySelect.value==='true';portInput.value=secure?'993':'143';app.querySelector('#imap-connection-hint').textContent='Sunucu: '+imapForm.elements.host.value+' · Port: '+portInput.value+' · '+(secure?'SSL/TLS':'STARTTLS');};
  securitySelect.onchange=updateImapPort;
  imapForm.elements.host.oninput=()=>{const secure=securitySelect.value==='true';app.querySelector('#imap-connection-hint').textContent='Sunucu: '+imapForm.elements.host.value+' · Port: '+portInput.value+' · '+(secure?'SSL/TLS':'STARTTLS');};
  imapForm.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(imapForm));d.secure=d.secure==='true';try{await api('/settings/imap',{method:'POST',body:JSON.stringify(d)});notify('IMAP ayarları kaydedildi.');await loadInbox();}catch(err){notify(err.message);}};
  app.querySelector('#imap-test').onclick=async()=>{const b=app.querySelector('#imap-test');b.disabled=true;b.textContent='Ayarlar kaydediliyor…';try{const form=app.querySelector('#imap-form');const d=Object.fromEntries(new FormData(form));d.secure=d.secure==='true';await api('/settings/imap',{method:'POST',body:JSON.stringify(d)});b.textContent='Test ediliyor…';const result=await api('/settings/imap/test',{method:'POST'});notify(result.message||'IMAP bağlantısı başarılı.');}catch(e){notify(e.message);}finally{b.disabled=false;b.textContent='Bağlantıyı test et';}};
  app.querySelector('#inbox-refresh').onclick=loadInbox;
  async function loadInbox(){
    const list=app.querySelector('#inbox-list');if(!list)return;list.textContent='Gelen kutusu kontrol ediliyor…';
    try{const data=await api('/mail/inbox?limit=50');if(!data.messages.length){list.innerHTML='<div class="empty">Gelen kutusunda e-posta bulunamadı.</div>';return;}
      list.innerHTML=data.messages.map(m=>'<button class="mail-row '+(m.unread?'unread':'')+'" data-mail-uid="'+m.uid+'"><span class="mail-from">'+esc(m.from.map(x=>x.name||x.address).join(', ')||'Gönderen bilinmiyor')+'</span><span class="mail-subject">'+esc(m.subject)+'</span><span class="mail-date">'+(m.date?new Date(m.date).toLocaleString('tr-TR'):'')+'</span></button>').join('');
      list.querySelectorAll('[data-mail-uid]').forEach(b=>b.onclick=()=>openMail(b.dataset.mailUid));
    }catch(e){list.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
  }
  async function openMail(uid){
    const detail=app.querySelector('#mail-detail');detail.innerHTML='E-posta açılıyor…';
    try{const m=await api('/mail/'+uid);detail.innerHTML='<div class="mail-detail-head"><h2>'+esc(m.subject)+'</h2><p><b>Gönderen:</b> '+esc(m.from)+'</p><p><b>Alıcı:</b> '+esc(m.to)+'</p><p><b>Tarih:</b> '+(m.date?new Date(m.date).toLocaleString('tr-TR'):'')+'</p></div><div class="mail-body">'+(m.text?'<pre>'+esc(m.text)+'</pre>':(m.html?'<p>Bu ileti HTML biçiminde. Güvenlik nedeniyle metin görünümü sunuluyor.</p>':'İleti içeriği boş.'))+'</div><p class="hint">Ek sayısı: '+m.attachments.length+'</p>';}catch(e){detail.textContent=e.message;}
  }
  await loadInbox();
};

const renderLogs = async () => {let logs=[];try{logs=(await api('/logs')).logs;}catch(e){notify(e.message);}
  const content='<div class="eyebrow">İŞLEM KAYITLARI</div><h1>Gönderim geçmişi</h1><p>Son 500 e-posta gönderim denemesi.</p><div class="panel table-wrap"><table><thead><tr><th>Tarih</th><th>Kanal</th><th>Alıcı</th><th>Durum</th><th>Hata</th></tr></thead><tbody>'+logs.map(x=>'<tr><td>'+new Date(x.sent_at).toLocaleString('tr-TR')+'</td><td>'+esc(x.channel)+'</td><td>'+esc(x.recipient)+'</td><td><span class="status '+(x.status==='sent'?'ok':'bad')+'">'+esc(x.status)+'</span></td><td>'+esc(x.error)+'</td></tr>').join('')+'</tbody></table></div>';
  shell(content);
};
(async()=>{try{const r=await api('/auth/me');user=r.user;await render();}catch{login();}})();
