import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { createRoot } from "react-dom/client";
import { Activity, ArrowDownUp, Bell, Building2, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Download, FileSpreadsheet, Filter, Globe2, LayoutDashboard, ListFilter, Mail, MoreHorizontal, Plus, Search, Settings2, SlidersHorizontal, Upload, Users, X, Phone, Wallet, Pencil, Trash2, ExternalLink, Menu } from "lucide-react";
import "./styles.css";

const STATUSES = ["Toplu mail gönderildi", "İletişime geçilecek", "Mail gönderildi", "Teklif iletildi", "Listede var", "Teklif reddedildi", "Kabul etti", "Aktif", "Spam"];
const REASONS = ["Oran yüksek", "Özellikler yetersiz", "Mevcut sağlayıcıyla devam", "Zamanlama uygun değil", "Diğer"];
const PARTNERS = ["N Kolay", "Aköde"];
const initial = [
  { id: 1, email: "finans@novatek.com.tr", company: "Novatek Teknoloji", phone: "+90 212 555 14 20", revenue: "₺25.000.000", provider: "iyzico", commission: "2,89", website: "https://novatek.com.tr", partner: "N Kolay", status: "", reason: "", notes: "E-ticaret hacmi yüksek. Teklif sonrası dönüş beklenecek.", reminder: "2026-12-10T11:00", reminderType: "Ara" },
  { id: 2, email: "muhasebe@evidea.com", company: "Evidea", phone: "+90 216 555 22 11", revenue: "₺80.000.000", provider: "PayTR", commission: "2,65", website: "https://evidea.com", partner: "Aköde", status: "", reason: "", notes: "Sözleşme süreci başlatılacak.", reminder: "", reminderType: "Mail at" },
  { id: 3, email: "info@urbanhome.com.tr", company: "Urban Home", phone: "+90 212 555 09 81", revenue: "₺12.000.000", provider: "Param", commission: "3,10", website: "https://urbanhome.com.tr", partner: "N Kolay", status: "", reason: "Oran yüksek", notes: "Mevcut komisyon oranını düşürmemizi bekliyor.", reminder: "", reminderType: "PF sor" },
  { id: 4, email: "satinalma@atlasgrup.com.tr", company: "Atlas Grup", phone: "+90 216 555 61 30", revenue: "₺42.000.000", provider: "Banka POS", commission: "2,95", website: "https://atlasgrup.com.tr", partner: "N Kolay", status: "", reason: "", notes: "İlk temas kurulacak.", reminder: "2026-12-11T14:30", reminderType: "Mail at" },
  { id: 5, email: "iletisim@monamoda.com", company: "Mona Moda", phone: "+90 212 555 40 12", revenue: "₺9.500.000", provider: "iyzico", commission: "3,20", website: "https://monamoda.com", partner: "Aköde", status: "", reason: "", notes: "Aktif müşteri. Aylık hacim kontrolü.", reminder: "", reminderType: "Ara" }
];
const money = (n) => n.toLocaleString("tr-TR");
const dateKey = (value) => { const d = value instanceof Date ? value : new Date(value); if (Number.isNaN(d.getTime())) return ""; return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const reminderTone = (value) => { const key = dateKey(value); const today = dateKey(new Date()); return key && key < today ? "overdue" : key === today ? "today" : ""; };
function extractEmailAddress(value) {
  if (Array.isArray(value)) return value.map(item => item?.address || "").find(Boolean)?.trim().toLowerCase() || "";
  if (value && typeof value === "object") {
    if (value.address) return String(value.address).trim().toLowerCase();
    if (value.value) return extractEmailAddress(value.value);
    if (value.text) return extractEmailAddress(value.text);
  }
  const text = String(value || "");
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : "";
}
function readSavedUi() { try { return JSON.parse(localStorage.getItem("sales-crm-ui")) || {}; } catch { return {}; } }
function App() {
  const [records, setRecords] = useState(() => { try { return JSON.parse(localStorage.getItem("sales-crm-records")) || initial; } catch { return initial; } });
  const [dashboardSummary,setDashboardSummary]=useState(null);
  const [dashboardStatuses,setDashboardStatuses]=useState({});
  const [reminderRecords,setReminderRecords]=useState([]);
  const [selected, setSelected] = useState(() => readSavedUi().selected ?? 1);
  const [query, setQuery] = useState(() => readSavedUi().query || "");
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [searchMatches, setSearchMatches] = useState([]);
  const [statusFilter, setStatusFilter] = useState(() => readSavedUi().statusFilter || "Tümü");
  const [partnerFilter, setPartnerFilter] = useState(() => readSavedUi().partnerFilter || "Tümü");
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [activeTab, setActiveTab] = useState(() => { const saved = readSavedUi().activeTab; return !saved || saved === "contacts" ? "overview" : saved; });
  const [uploadedLists, setUploadedLists] = useState([]);
  const [importResult, setImportResult] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleteSelectedIds, setDeleteSelectedIds] = useState([]);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteListFileRef = useRef(null);
  const [sentImportPreview, setSentImportPreview] = useState(null);
  const [sentImportLoading, setSentImportLoading] = useState(false);
  const [sentImportStage, setSentImportStage] = useState("");
  const [poolDiagnostics, setPoolDiagnostics] = useState(null);
  const [poolDiagnosticsLoading, setPoolDiagnosticsLoading] = useState(false);
  const [listsLoading, setListsLoading] = useState(false);
  const [emailActivities, setEmailActivities] = useState([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState(() => readSavedUi().activityFilter || "all");
  const [contactView, setContactView] = useState("all");
  const [startProcessOpen, setStartProcessOpen] = useState(false);
  const [startProcessStatus, setStartProcessStatus] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const fileRef = useRef(null);
  const sentFileRef = useRef(null);

  const [form, setForm] = useState({});
  const [turnoverData,setTurnoverData]=useState({uploads:[],entries:[]});
  const [turnoverLoading,setTurnoverLoading]=useState(false);
  const [turnoverUploading,setTurnoverUploading]=useState(false);
  const [unmatchedTurnoverMembers,setUnmatchedTurnoverMembers]=useState([]);
  const turnoverFileRef=useRef(null);
  const [toast, setToast] = useState("");
  const [importing, setImporting] = useState(false);
  const [poolDownloadLoading, setPoolDownloadLoading] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [saveFormError, setSaveFormError] = useState("");
  const [visibleCount, setVisibleCount] = useState(() => readSavedUi().visibleCount || 10);
  const [detailOpen, setDetailOpen] = useState(() => !!readSavedUi().detailOpen);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [mailTestOpen, setMailTestOpen] = useState(false);
  const [mailComposeOpen, setMailComposeOpen] = useState(false);
  const [mailComposeTo, setMailComposeTo] = useState("");
  const [mailComposeSubject, setMailComposeSubject] = useState("");
  const [mailComposeBody, setMailComposeBody] = useState("");
  const [mailComposeBusy, setMailComposeBusy] = useState(false);
  const [mailTestUser, setMailTestUser] = useState("tuba.uludag@pm.paynkolay.com.tr");
  const [mailTestPassword, setMailTestPassword] = useState("");
  const [mailTestBusy, setMailTestBusy] = useState(false);
  const [mailDiagBusy, setMailDiagBusy] = useState(false);
  const [mailDiagResult, setMailDiagResult] = useState(null);
  const [mailTestResult, setMailTestResult] = useState(null);
  const [mailMessages, setMailMessages] = useState([]);
  const mailInboxLoaded = useRef(false);
  const mailInboxRequest = useRef(null);
  const [showAllRelatedEmails, setShowAllRelatedEmails] = useState(false);
  const [mailLoading, setMailLoading] = useState(false);
  const [mailError, setMailError] = useState("");
  const [openedMail, setOpenedMail] = useState(null);
  const [mailDetailLoading, setMailDetailLoading] = useState(false);
  const [notificationOpen,setNotificationOpen]=useState(false);
  const [detailReturnTab, setDetailReturnTab] = useState(null);

  const navigateTab = (tab) => {
    if (tab === activeTab) {
      if (tab === "contacts") setDetailOpen(false);
      return;
    }
    const nextDetailOpen = tab === "contacts" || tab === "inbox" ? false : detailOpen;
    window.history.pushState({ crmTab: tab, detailOpen: nextDetailOpen, selected }, "");
    setActiveTab(tab);
    if (tab === "contacts" || tab === "inbox") setDetailOpen(false);
  };

  useEffect(() => {
    if (!window.history.state?.crmTab) {
      window.history.replaceState({ crmTab: activeTab, detailOpen, selected }, "");
    }
    const handlePopState = (event) => {
      const state = event.state || {};
      if (state.crmTab) setActiveTab(state.crmTab);
      if (typeof state.detailOpen === "boolean") setDetailOpen(state.detailOpen);
      if (state.selected !== undefined) setSelected(state.selected);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("sales-crm-ui", JSON.stringify({ activeTab, contactView, selected, query, statusFilter, partnerFilter, activityFilter, visibleCount, detailOpen })); } catch {}
  }, [activeTab, contactView, selected, query, statusFilter, partnerFilter, activityFilter, visibleCount, detailOpen]);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/session").then(r => r.json()).then(session => {
      if (!live) return;
      setAuthenticated(!!session.authenticated);
      if (session.authenticated) { Promise.all([fetch("/api/dashboard/summary",{cache:"no-store"}),fetch("/api/contacts/reminders",{cache:"no-store"})]).then(async ([a,b])=>{if(!a.ok||!b.ok)throw new Error("dashboard preload failed");const [summaryData,reminderData]=await Promise.all([a.json(),b.json()]);if(!live)return;setDashboardSummary(summaryData.summary||null);setDashboardStatuses(summaryData.statuses||{});setReminderRecords(reminderData.reminders||[]);}).catch(()=>{}); fetch("/api/contacts").then(r => { if (!r.ok) throw new Error("load failed"); return r.json(); }).then(data => {
        if (!live) return;
        setRecords(data);
        setSelected(current => data.some(r => String(r.id) === String(current)) ? current : (data[0]?.id ?? null));
      }); }
    }).catch(() => { if (live) setAuthError("Sunucuya bağlanılamadı. Biraz sonra tekrar deneyin."); })
      .finally(() => { if (live) setAuthLoading(false); });
    return () => { live = false; };
  }, []);


  const openContactCard = (record) => {
    if (!record) return;
    setDetailReturnTab(activeTab);
    const nextState = { crmTab: "contacts", detailOpen: true, selected: record.id, returnTab: activeTab };
    window.history.pushState(nextState, "");
    setActiveTab("contacts");
    setSelected(record.id);
    setContactView("all");
    setQuery("");
    setStatusFilter("Tümü");
    setPartnerFilter("Tümü");
    setDetailOpen(true);
    setNotificationOpen(false);
  };
  const closeContactCard = () => {
    setDetailOpen(false);
    if (detailReturnTab && detailReturnTab !== activeTab) {
      const nextState = { crmTab: detailReturnTab, detailOpen: false, selected };
      window.history.pushState(nextState, "");
      setActiveTab(detailReturnTab);
    }
    setDetailReturnTab(null);
  };
  const markNotificationRead=async item=>{openContactCard(item);setNotificationOpen(false);};
  const toggleContactReminder=async (record, completed)=>{const previous=records;const stamp=completed?new Date().toISOString():null;const next=previous.map(r=>String(r.id)===String(record.id)?{...r,reminderCompleted:completed,reminderCompletedAt:stamp}:r);setRecords(next);try{const response=await fetch("/api/contacts/"+encodeURIComponent(record.id)+"/reminder-completion",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({completed})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Hatırlatma güncellenemedi.");if(data.record){setRecords(xs=>xs.map(r=>String(r.id)===String(record.id)?{...r,...data.record}:r));setReminderRecords(xs=>xs.map(r=>String(r.id)===String(record.id)?{...r,...data.record}:r));}}catch(error){setRecords(previous);notify(error.message||"Hatırlatma güncellenemedi.");}};
  const todayDateKey = dateKey(new Date());
  const todayContactReminders = reminderRecords.filter(r => r.reminder && !r.reminderCompleted && dateKey(r.reminder) === todayDateKey).sort((a,b) => String(a.reminder).localeCompare(String(b.reminder)));
  const unreadNotificationCount = todayContactReminders.length;
  const loadInbox = async (force = true) => {
    if (!force && mailInboxLoaded.current) return;
    if (mailInboxRequest.current) return mailInboxRequest.current;
    setMailLoading(true); setMailError("");
    mailInboxRequest.current = (async () => {
      try {
        const response = await fetch("/api/mail/inbox?limit=150", { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Gelen kutusu alınamadı.");
        setMailMessages(Array.isArray(data.messages) ? data.messages : []);
        mailInboxLoaded.current = true;
      } catch (error) { setMailError(error.message || "Gelen kutusu alınamadı."); }
      finally { setMailLoading(false); mailInboxRequest.current = null; }
    })();
    return mailInboxRequest.current;
  };
  const openInboxMessage = async (message) => {
    setOpenedMail(null); setMailDetailLoading(true); setMailError("");
    try {
      const response = await fetch("/api/mail/message/" + encodeURIComponent(message.uid), { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "E-posta açılamadı.");
      setOpenedMail(data);
      const senderEmail = extractEmailAddress(data.from || message.from);
      const bounceNotice = /undeliver|delivery.status.notification|mail delivery failed|failure notice|returned mail|address not found|recipient address rejected|mailer-daemon|postmaster/i.test(String(data.subject || message.subject || "") + " " + senderEmail);
      const bodyText = String(data.text || data.html || data.body || "");
      const bounceTarget = bounceNotice ? records.find(r => bodyText.toLowerCase().includes(String(r.email || "").toLowerCase())) : null;
      if (bounceTarget) await createEmailActivity({contactId:bounceTarget.id,email:bounceTarget.email,type:"delivery_error",subject:data.subject || message.subject || "",details:"E-posta sunucusundan teslimat hatası bildirimi alındı.",sourceUid:String(message.uid || "")}, false);
      else if (senderEmail && records.some(r => String(r.email || "").trim().toLowerCase() === senderEmail)) await createEmailActivity({email:senderEmail,type:"reply_received",subject:data.subject || message.subject || "",details:"Gelen kutusunda firmadan yanıt algılandı.",sourceUid:String(message.uid || "")}, false);
      if (message.unread) {
        fetch("/api/mail/message/" + encodeURIComponent(message.uid) + "/seen", { method: "POST" }).catch(() => {});
        setMailMessages(items => items.map(item => item.uid === message.uid ? { ...item, unread: false } : item));
      }
    } catch (error) { setMailError(error.message || "E-posta açılamadı."); }
    finally { setMailDetailLoading(false); }
  };
  const loadDashboardReminders = async () => {
    try {
      const [reminderResponse,summaryResponse]=await Promise.all([
        fetch("/api/contacts/reminders",{cache:"no-store"}),
        fetch("/api/dashboard/summary",{cache:"no-store"})
      ]);
      if(!reminderResponse.ok||!summaryResponse.ok) throw new Error("Hatırlatma verileri alınamadı.");
      const [reminderData,summaryData]=await Promise.all([reminderResponse.json(),summaryResponse.json()]);
      setReminderRecords(reminderData.reminders||[]);
      setDashboardSummary(summaryData.summary||null);
      setDashboardStatuses(summaryData.statuses||{});
    } catch(error) { console.error("Dashboard reminder refresh:",error); }
  };
  useEffect(() => {
    if (!authenticated) return;
    if (activeTab === "overview" || activeTab === "reminders") loadDashboardReminders();
    if (activeTab === "inbox") {
      loadInbox(true);
    }
    if (activeTab === "lists") loadUploadedLists();
    if (activeTab === "emailTracking") loadEmailActivities();
  }, [authenticated, activeTab]);
  const loadEmailActivities = async () => { setActivitiesLoading(true); try { const response=await fetch("/api/email-activities"); const data=await response.json(); if(!response.ok) throw new Error(data.error||"E-posta hareketleri alınamadı."); setEmailActivities(data.activities||[]); } catch(error){ notify(error.message||"E-posta hareketleri alınamadı."); } finally { setActivitiesLoading(false); } };
  const createEmailActivity = async (payload, showNotice=true) => { try { const response=await fetch("/api/email-activities",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}); const data=await response.json().catch(()=>({})); if(!response.ok) throw new Error(data.error||"E-posta hareketi kaydedilemedi."); if(data.activity) setEmailActivities(items=>[data.activity,...items.filter(x=>x.id!==data.activity.id)]); if(showNotice) notify("E-posta hareketi kaydedildi."); return true; } catch(error){ if(showNotice) notify(error.message||"E-posta hareketi kaydedilemedi."); return false; } };
  const openMailComposer = (record = null) => { setMailComposeTo(record?.email || ""); setMailComposeSubject(""); setMailComposeBody(""); setMailComposeOpen(true); };
  const sendCrmEmail = async (e) => {
    e.preventDefault();
    setMailComposeBusy(true);
    try {
      const response = await fetch("/api/mail/send", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({to:mailComposeTo,subject:mailComposeSubject,text:mailComposeBody}) });
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || "E-posta gönderilemedi.");
      const recipient = mailComposeTo.trim().toLowerCase();
      const contact = records.find(r=>String(r.email||"").trim().toLowerCase()===recipient);
      await createEmailActivity({contactId:contact?.id||null,email:recipient,type:"sent",subject:mailComposeSubject,details:"CRM uygulamasından gönderildi."},false);
      setMailComposeOpen(false);
      notify("E-posta gönderimi tamamlandı.");
      if(activeTab==="emailTracking") loadEmailActivities();
    } catch(error) { notify(error.message || "E-posta gönderilemedi."); }
    finally { setMailComposeBusy(false); }
  };
  const loadUploadedLists = async () => { setListsLoading(true); try { const response=await fetch("/api/uploaded-lists"); const data=await response.json(); if(!response.ok) throw new Error(data.error||"Listeler alınamadı."); setUploadedLists(data.lists||[]); } catch(error){ notify(error.message||"Yüklenen listeler alınamadı."); } finally { setListsLoading(false); } };
  const registerUploadedList = async (file, count, type, emails) => {
    const canonical=[...new Set((emails||[]).map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))].sort().join("\\n");
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical));
    const contentHash=[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
    const response=await fetch("/api/uploaded-lists",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:file.name,personCount:count,listType:type,contentHash}),signal:AbortSignal.timeout(30000)});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error||"Liste geçmişi kaydedilemedi.");
    await loadUploadedLists();
    return data.list;
  };
  const deleteUploadedList = async (id) => { if(!confirm("Bu yüklenen liste kaydı silinsin mi? Firma kayıtları etkilenmez.")) return; const response=await fetch("/api/uploaded-lists/"+encodeURIComponent(id),{method:"DELETE"}); const data=await response.json().catch(()=>({})); if(!response.ok) return notify(data.error||"Liste silinemedi."); setUploadedLists(items=>items.filter(item=>item.id!==id)); notify("Liste kaydı silindi. Firma kayıtları korunuyor."); };

  const previewDeleteList = async (file) => {
    if (!file) return;
    setDeletePreview(null);
    setDeletePreviewLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const sheetName = workbook.SheetNames.includes("Temiz liste") ? "Temiz liste" : workbook.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "" });
      const emailColumn = Object.keys(rows[0] || {}).find(key => /temiz e-posta|e-?posta|email|mail/i.test(key));
      if (!emailColumn) throw new Error("Dosyada e-posta sütunu bulunamadı.");
      const emails = [...new Set(rows.flatMap(row => String(row[emailColumn] || "").split(/[;,\n\r]+/).map(value => value.trim().toLowerCase()).filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))))];
      if (!emails.length) throw new Error("Dosyada geçerli e-posta adresi bulunamadı.");
      const response = await fetch("/api/contacts/delete-preview", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails }), signal: AbortSignal.timeout(120000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Eşleştirme başarısız.");
      setDeletePreview({ ...data, fileName: file.name, sourceRows: rows.length });
      setDeleteSelectedIds([]);
      notify("CRM eşleştirmesi tamamlandı. Hiçbir firma silinmedi.");
    } catch (error) {
      notify(error.message || "Dosya kontrol edilemedi.");
    } finally {
      setDeletePreviewLoading(false);
      if (deleteListFileRef.current) deleteListFileRef.current.value = "";
    }
  };
  const toggleDeleteGroup = (blank) => {
    if (!deletePreview) return;
    const groupIds = (deletePreview.matches || []).filter(row => blank ? !String(row.status || "").trim() : !!String(row.status || "").trim()).map(row => String(row.id));
    setDeleteSelectedIds(current => {
      const next = new Set(current);
      const allSelected = groupIds.length > 0 && groupIds.every(id => next.has(id));
      groupIds.forEach(id => allSelected ? next.delete(id) : next.add(id));
      return [...next];
    });
  };
  const toggleDeleteContact = (id) => setDeleteSelectedIds(current => current.includes(String(id)) ? current.filter(value => value !== String(id)) : [...current, String(id)]);
  const deleteSelectedContacts = async () => {
    if (!deleteSelectedIds.length || deleteBusy) return;
    if (!window.confirm(deleteSelectedIds.length.toLocaleString("tr-TR") + " firma CRM'den kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam edilsin mi?")) return;
    setDeleteBusy(true);
    try {
      const response = await fetch("/api/contacts/delete-selected", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ids:deleteSelectedIds,confirm:true}), signal:AbortSignal.timeout(120000)
      });
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || "Firmalar silinemedi.");
      const refreshed = await fetch("/api/contacts",{cache:"no-store"});
      if (!refreshed.ok) throw new Error("Silme tamamlandı ancak firma listesi yenilenemedi.");
      setRecords(await refreshed.json());
      setDeleteSelectedIds([]);
      setDeletePreview(null);
      notify(data.deleted.toLocaleString("tr-TR")+" firma CRM'den silindi.");
    } catch(error) { notify(error.message || "Toplu silme başarısız."); }
    finally { setDeleteBusy(false); }
  };
  const closeMailTest = () => { setMailTestOpen(false); setMailTestPassword(""); setMailTestResult(null); setMailDiagResult(null); };
  const diagnoseMailServer = async () => {
    setMailDiagBusy(true); setMailDiagResult(null);
    try {
      const response = await fetch("/api/mail/diagnostics");
      const data = await response.json().catch(() => ({}));
      const details = ["DNS: " + (data.dns || []).join(", "), "TCP: " + (data.tcp || "başarısız"), "TLS: " + (data.tls || "başarısız"), "IMAP: " + (data.imapGreeting || data.error?.message || "yanıt alınamadı"), data.certificateCN ? "Sertifika: " + data.certificateCN : ""].filter(Boolean).join(" · ");
      setMailDiagResult({ok:!!data.ok,text:(data.ok?"Railway sunucusundan IMAP erişimi başarılı. ":"Railway sunucusundan IMAP erişimi başarısız. ")+details});
    } catch(error) { setMailDiagResult({ok:false,text:error.message || "Tanılama isteği başarısız."}); }
    finally { setMailDiagBusy(false); }
  };
  const testMailConnection = async (e) => {
    e.preventDefault(); setMailTestBusy(true); setMailTestResult(null);
    try {
      const response = await fetch("/api/mail/test", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({user:mailTestUser,pass:mailTestPassword}) });
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || "Bağlantı testi başarısız.");
      setMailTestResult({ok:true,text:data.message+" Gelen kutusunda "+data.messages+" mesaj bulundu."});
      setMailTestPassword("");
    } catch(error) { setMailTestResult({ok:false,text:error.message || "Bağlantı testi başarısız."}); }
    finally { setMailTestBusy(false); }
  };
  const save = async (next) => {
    try {
      const removed = records.filter(old => !next.some(item => String(item.id) === String(old.id)));
      const changed = next.filter(item => {
        const old = records.find(r => String(r.id) === String(item.id));
        return old && JSON.stringify(old) !== JSON.stringify(item);
      });
      let response;
      if (removed.length === 1 && changed.length === 0) {
        response = await fetch("/api/contacts/" + encodeURIComponent(removed[0].id), { method: "DELETE" });
      } else if (changed.length === 1 && removed.length === 0) {
        response = await fetch("/api/contacts/" + encodeURIComponent(changed[0].id), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ record: changed[0] })
        });
      } else {
        throw new Error("Birden fazla kaydı aynı anda güncelleme desteklenmiyor.");
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Firma kaydedilemedi.");
      setRecords(next);
      return true;
    } catch (error) {
      notify(error?.message || "Sunucuya kaydedilemedi. Mevcut liste korunuyor.");
      return false;
    }
  };
  const searchIndex = useMemo(() => records.map(r => ({record:r, haystack:[r.email,r.company,r.phone].filter(Boolean).join(" ").toLocaleLowerCase("tr-TR")})), [records]);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("tr-TR");
    return searchIndex.filter(({record,haystack}) =>
      (statusFilter === "Tümü" || record.status === statusFilter) &&
      (partnerFilter === "Tümü" || record.partner === partnerFilter) &&
      (!term || haystack.includes(term))
    ).map(item => item.record);
  }, [searchIndex, statusFilter, partnerFilter, query]);
  const visibleRecords = filtered.slice(0, visibleCount);
  const current = filtered.find(r => String(r.id) === String(selected)) || null;
  const relatedIncomingEmails = current ? mailMessages.filter(message => extractEmailAddress(message.from) === String(current.email || "").trim().toLowerCase()).sort((a,b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()) : [];
  const visibleRelatedIncomingEmails = showAllRelatedEmails ? relatedIncomingEmails : relatedIncomingEmails.slice(0,5);
  useEffect(() => { if (authenticated && activeTab === "contacts" && detailOpen && current?.email) loadInbox(); }, [authenticated, activeTab, detailOpen, current?.email]);
  const counts = dashboardSummary ? {total:dashboardSummary.total,pool:dashboardSummary.pool,inSales:dashboardSummary.in_sales,offered:dashboardSummary.offered,active:dashboardSummary.active,reminders:dashboardSummary.reminders} : { total: records.length, pool: records.filter(r => !String(r.status || "").trim()).length, inSales: records.filter(r => r.isInSalesProcess).length, offered: records.filter(r => r.status === "Teklif iletildi").length, active: records.filter(r => r.status === "Aktif").length, reminders: records.filter(r => r.reminder).length };
  const getSenderRecord = (value) => {
    const email = extractEmailAddress(value);
    return email ? records.find(r => String(r.email || "").trim().toLowerCase() === email) || null : null;
  };
  const getSenderStatusLabel = (value) => {
    const email = extractEmailAddress(value);
    if (!email) return "Kayıt yok";
    const record = getSenderRecord(email);
    if (!record || !String(record.status || "").trim()) return "Kayıt yok";
    return record.status;
  };
  const pendingMailCount = mailMessages.filter(message => {
    const status = getSenderStatusLabel(message.from);
    return status === "Kayıt yok" || status === "Toplu mail gönderildi";
  }).length;
  const notify = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2600); };
  const openNew = () => { setSaveFormError(""); setEditing(null); setForm({ email:"", company:"", phone:"", revenue:"", provider:"", commission:"", website:"", partner:"", status:"", isInSalesProcess:false, reason:"", notes:"", reminder:"", reminderType:"Ara", nkolayMemberNo:"", payoutRate:"" }); setModal(true); };
  const openNewFromEmail = (email) => {
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) return notify("Gönderen e-posta adresi bulunamadı.");
    const existing = records.find(r => String(r.email || "").trim().toLowerCase() === normalized);
    if (existing) {
      setEditing(existing.id);
      setForm({ ...existing });
      setModal(true);
      notify("Kayıtlı listede bulundu. Mevcut bilgiler forma getirildi.");
      return;
    }
    setEditing(null);
    setForm({ email: normalized, company: "", phone: "", revenue: "", provider: "", commission: "", website: "", partner: "", status: "", isInSalesProcess:false, reason: "", notes: "", reminder: "", reminderType: "Ara", nkolayMemberNo:"", payoutRate:"" });
    setModal(true);
  };
  const openEdit = (r) => { setSaveFormError(""); setEditing(r.id); setForm({...r}); setModal(true); };
  const setField = (k,v) => setForm(f => ({...f,[k]:v}));
  const updateContactReason = async (record, reason, rejectionMailDate = record.rejectionMailDate || "") => {
    const previous = {reason:record.reason || "", rejectionMailDate:record.rejectionMailDate || ""};
    const next = {reason, rejectionMailDate};
    setRecords(items => items.map(item => String(item.id) === String(record.id) ? {...item, ...next} : item));
    try {
      const response = await fetch("/api/contacts/" + encodeURIComponent(record.id) + "/reason", {
        method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify(next)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Red bilgileri kaydedilemedi.");
    } catch(error) {
      setRecords(items => items.map(item => String(item.id) === String(record.id) ? {...item, ...previous} : item));
      notify(error.message || "Red bilgileri kaydedilemedi.");
    }
  };
  const updateContactStatus = async (record, status) => {
    try {
      const response = await fetch("/api/contacts/" + encodeURIComponent(record.id) + "/status", {
        method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({status})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Firma statüsü güncellenemedi.");
      const updated = records.map(r => String(r.id) === String(record.id) ? data.record : r);
      setRecords(updated);
      notify("Firma statüsü güncellendi.");
    } catch(error) {
      notify(error.message || "Firma statüsü güncellenemedi.");
    }
  };
  const beginSalesProcess = async () => { if (!current) return; if (!startProcessStatus) return notify("Satış sürecini başlatmak için ilk statüyü seçmelisiniz."); const next=records.map(r=>r.id===current.id?{...r,isInSalesProcess:true,status:startProcessStatus}:r); const saved=await save(next); if(!saved)return; setStartProcessOpen(false); setStartProcessStatus(""); setContactView("sales"); notify("Firma satış sürecine alındı."); };
  const saveForm = async (e) => {
    e.preventDefault();
    if (savingForm) return;
    const email = String(form.email || "").trim().toLowerCase();
    if (!email) return notify("E-posta adresi zorunludur.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return notify("Geçerli bir e-posta adresi girin.");
    const duplicate = records.find(r => String(r.email || "").trim().toLowerCase() === email && r.id !== editing);
    if (duplicate) {
      setSaveFormError("Bu e-posta adresi zaten kayıtlı. Mevcut firma kaydını açıp bilgilerini güncelleyebilirsiniz.");
      return;
    }
    setSaveFormError("");
    setSavingForm(true);
    try {
      const previousRecord = editing ? records.find(r => String(r.id) === String(editing)) : null;
      const cleanForm = { ...form, email, partner: String(form.partner || "").trim(), nkolayMemberNo:String(form.nkolayMemberNo||"").trim(), payoutRate:String(form.payoutRate||"").trim() };
      const duplicateMember = cleanForm.nkolayMemberNo && records.find(r => String(r.nkolayMemberNo||"").trim() === cleanForm.nkolayMemberNo && String(r.id) !== String(editing||""));
      if (duplicateMember) throw new Error("Bu üye işyeri numarası başka bir firmada kayıtlı.");
      if (previousRecord && String(previousRecord.reminder || "") !== String(cleanForm.reminder || "")) {
        cleanForm.reminderCompleted = false;
        cleanForm.reminderCompletedAt = null;
      }
      if (editing) {
        const next = records.map(r => r.id === editing ? { ...r, ...cleanForm } : r);
        const response = await fetch("/api/contacts/" + encodeURIComponent(editing), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ record: { ...cleanForm, id: editing } })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Firma bilgileri kaydedilemedi.");
        setRecords(records.map(r => String(r.id) === String(editing) ? (data.record || next.find(n => String(n.id) === String(editing))) : r));
      } else {
        cleanForm.isInSalesProcess = !!String(cleanForm.status || "").trim();
        const id = crypto.randomUUID();
        const response = await fetch("/api/contacts/create", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ record: { ...cleanForm, id } })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Firma kaydedilemedi.");
        const created = data.record;
        const updated = [created, ...records.filter(r => r.id !== created.id)];
        setRecords(updated);

        setSelected(created.id);
        setQuery(email);
        setContactView(created.isInSalesProcess ? "sales" : "pool");
        setStatusFilter("Tümü");
      }
      setModal(false);
      notify(editing ? "Firma bilgileri güncellendi." : (form.status ? "Firma satış sürecine eklendi." : "Firma havuza eklendi."));
    } catch (error) {
      const message = error?.message || "Firma kaydedilemedi. Beklenmeyen bir hata oluştu.";
      setSaveFormError(message);
      notify(message);
    } finally {
      setSavingForm(false);
    }
  };
  const loadTurnover = async () => {
    setTurnoverLoading(true);
    try { const response=await fetch("/api/turnover",{cache:"no-store"}); const data=await response.json(); if(!response.ok)throw new Error(data.error||"Ciro verileri alınamadı."); setTurnoverData(data); }
    catch(error){notify(error.message||"Ciro verileri alınamadı.");}
    finally{setTurnoverLoading(false);}
  };
  useEffect(()=>{if(authenticated&&activeTab==="turnover")loadTurnover();},[authenticated,activeTab]);
  const importTurnoverFile = async (event) => {
    const input=event.currentTarget; const file=input.files?.[0]; if(!file)return; input.value="";
    setTurnoverUploading(true);
    try{
      const workbook=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:false});
      const normalize=value=>String(value??"").trim().toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i").replace(/[^a-z0-9]/g,"");
      const sheet=workbook.Sheets[workbook.SheetNames[0]];
      const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:true});
      let headerIndex=-1,memberIndex=-1,amountIndex=-1,countIndex=-1;
      for(let i=0;i<Math.min(rows.length,30);i++){
        const headers=rows[i].map(normalize);
        const m=headers.findIndex(v=>v==="uyeisyeri"||v.includes("uyeisyeri"));
        const a=headers.findIndex(v=>v==="tutar"||v.includes("tutar"));
        if(m>=0&&a>=0){headerIndex=i;memberIndex=m;amountIndex=a;countIndex=headers.findIndex(v=>v==="adet"||v.includes("islemadedi"));break;}
      }
      if(headerIndex<0)throw new Error("Excel içinde Üye İşyeri ve Tutar sütunları bulunamadı.");
      const parseAmount=value=>{
        if(typeof value==="number")return value;
        let v=String(value??"").trim().replace(/[^0-9,.-]/g,"");
        if(v.includes(",")&&v.includes(".")){if(v.lastIndexOf(",")>v.lastIndexOf("."))v=v.replace(/\\./g,"").replace(",",".");else v=v.replace(/,/g,"");}
        else if(v.includes(","))v=v.replace(",",".");
        const n=Number(v);return Number.isFinite(n)?n:NaN;
      };
      const grouped=new Map();
      for(const row of rows.slice(headerIndex+1)){
        const memberNo=String(row[memberIndex]??"").trim();if(!memberNo)continue;
        const amount=parseAmount(row[amountIndex]);if(!Number.isFinite(amount)||amount<0)continue;
        const current=grouped.get(memberNo)||{memberNo,amount:0,transactionCount:0};
        current.amount+=amount;current.transactionCount+=countIndex>=0?Math.max(0,Math.trunc(Number(row[countIndex])||0)):0;grouped.set(memberNo,current);
      }
      if(!grouped.size)throw new Error("Excel dosyasında geçerli ciro kaydı bulunamadı.");
      const today=new Date().toISOString().slice(0,10);
      const entries=[...grouped.values()];
      const checkResponse=await fetch("/api/turnover/match-check",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({entries})});
      const check=await checkResponse.json().catch(()=>({}));
      if(!checkResponse.ok)throw new Error(check.error||"Üye işyeri eşleştirme kontrolü yapılamadı.");
      if(check.duplicateMemberNos?.length)throw new Error("CRM'de birden fazla firmaya kayıtlı üye işyeri numarası var: "+check.duplicateMemberNos.slice(0,5).join(", "));
      setUnmatchedTurnoverMembers(check.unmatched||[]);
      const response=await fetch("/api/turnover/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({periodStart:today,periodEnd:today,fileName:file.name,entries})});
      const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"Ciro raporu kaydedilemedi.");
      await loadTurnover();
      notify("Ciro raporu kaydedildi. "+result.matched+" firma eşleşti, "+result.unmatched+" kayıt eşleşmedi.");
    }catch(error){notify(error.message||"Excel dosyası işlenemedi.");}
    finally{setTurnoverUploading(false);}
  };
  const importFile = async (e) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = ""; // Allow the same file to be selected again, including on iOS Safari.
    setImporting(true);
    try {
      if (file.size > 40 * 1024 * 1024) throw new Error("Dosya boyutu 40 MB sınırını aşıyor.");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const normalize = value => String(value ?? "").trim().toLocaleLowerCase("tr-TR")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i")
        .replace(/[^a-z0-9]/g, "");
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const aliases = {
        email: ["email","eposta","epostasi","mail","emailadresi","epostaadresi","elektronikposta","iletisimmail","kurumsalmail"],
        company: ["firma","firmadi","sirket","sirketadi","company","companyname","kurum","kurumadi","ticariunvan","firmaunvani","kurumunvani","isletmeadi","marka","brand"],
        phone: ["telefon","telefonno","telefonnumarasi","phone","phonenumber","tel","gsm","ceptelefonu","mobile","mobil","iletisimtelefonu","yetkilitelefonu"],
        revenue: ["ciro","yillikciro","aylikciro","cirohacmi","hacim","islemhacmi","yillikhacim","volume","revenue","turnover","satishacmi"],
        provider: ["odemekurulusu","odemesaglayici","mevcutodemekurulusu","sanalpos","posfirmasi","poskurulusu","paymentprovider","provider","mevcutbanka","banka"],
        commission: ["komisyon","komisyonorani","oran","commission","commissionrate","posorani","mevcutoran","mevcutkomisyon"],
        website: ["website","websitesi","web","site","internetadresi","domain","alanadi","url"],
        notes: ["not","notlar","aciklama","detay","detaylar","notes","description","yorum","sonuc","gorüsmenotu"],
        contactTitle: ["unvan","gorev","pozisyon","yetki","yetkiliunvani","kisigorevi","jobtitle","title","position","contacttitle"],
        sector: ["sektor","sektoru","faaliyetsektoru","industry","category"],
        city: ["sehir","il","city","province"],
        address: ["adres","acikadres","firmaadresi","address"],
        products: ["urunler","urungrubu","urunlerurungrubu","products","productgroups"],
        contactName: ["yetkiliadi","ilgilikisi","adsoyad","contact","contactname","person","fullname","isim"]
      };
      const findColumn = (headers, keys) => headers.findIndex(h => keys.some(k => h === normalize(k) || h.includes(normalize(k))));
      const allSheets = workbook.SheetNames.map(sheetName => ({
        sheetName,
        rows: XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: "", raw: false })
      })).filter(s => s.rows.length);
      if (!allSheets.length) throw new Error("Dosyada okunabilir veri bulunamadı.");
      const crmSet = new Set(records.map(r => String(r.email || "").trim().toLowerCase()).filter(Boolean));
      const crmSentStatusSet = new Set(records
        .filter(r => String(r.status || "").trim() === "Mail gönderildi")
        .map(r => String(r.email || "").trim().toLowerCase())
        .filter(Boolean));
      const fileSeen = new Set();
      const imported = [];
      let invalid = 0, existingInCrm = 0, existingInSentList = 0, repeatedInFile = 0, detectedSheets = 0;

      for (const { rows } of allSheets) {
        let headerRowIndex = 0;
        let headers = (rows[0] || []).map(normalize);
        let emailI = findColumn(headers, aliases.email);
        if (emailI < 0) {
          for (let i = 1; i < Math.min(rows.length, 8); i++) {
            const candidate = (rows[i] || []).map(normalize);
            const idx = findColumn(candidate, aliases.email);
            if (idx >= 0) { emailI = idx; headerRowIndex = i; headers = candidate; break; }
          }
        }
        if (emailI < 0) {
          const scanRows = rows.slice(0, Math.min(rows.length, 30));
          const width = Math.max(0, ...scanRows.map(r => r.length));
          let bestIndex = -1, bestCount = 0;
          for (let col = 0; col < width; col++) {
            const count = scanRows.filter(r => emailPattern.test(String(r[col] ?? "").trim())).length;
            if (count > bestCount) { bestCount = count; bestIndex = col; }
          }
          if (bestIndex >= 0 && bestCount > 0) { emailI = bestIndex; headerRowIndex = -1; headers = []; }
        }
        if (emailI < 0) continue;
        detectedSheets++;
        const columns = {};
        for (const key of Object.keys(aliases)) columns[key] = headers.length ? findColumn(headers, aliases[key]) : -1;
        columns.email = emailI;
        const unknownHeaders = headerRowIndex >= 0 ? headers.map((h, i) => ({ h, i }))
          .filter(x => x.h && !Object.entries(aliases).some(([key, list]) => key !== "email" && list.some(a => x.h === normalize(a) || x.h.includes(normalize(a))))) : [];
        const startRow = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
        for (const row of rows.slice(startRow)) {
          const rawEmail = String(row[emailI] ?? "").trim().toLocaleLowerCase("tr-TR");
          if (!rawEmail) continue;
          const emailMatches = rawEmail.match(/[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/gi) || [];
          if (!emailMatches.length) { invalid++; continue; }
          for (const matchedEmail of emailMatches) {
            const email = matchedEmail.toLowerCase();
            if (!emailPattern.test(email)) { invalid++; continue; }
            if (fileSeen.has(email)) { repeatedInFile++; continue; }
            fileSeen.add(email);
            if (crmSet.has(email)) {
              existingInCrm++;
              // Send existing CRM emails too: the backend only appends source_list
              // for matches and does not overwrite their CRM fields.
              imported.push({ id: crypto.randomUUID(), email, sourceList: file.name });
              continue;
            }
            const value = key => columns[key] >= 0 ? String(row[columns[key]] ?? "").trim() : "";
            const notes = [];
            if (value("notes")) notes.push(value("notes"));
            if (value("contactName")) notes.push("Yetkili kişi: " + value("contactName"));
            if (value("contactTitle")) notes.push("Ünvan / görev: " + value("contactTitle"));
            if (value("sector")) notes.push("Sektör: " + value("sector"));
            if (value("city")) notes.push("Şehir: " + value("city"));
            if (value("address")) notes.push("Adres: " + value("address"));
            if (value("products") && value("products") !== "—" && value("products") !== "-") notes.push("Ürünler: " + value("products").slice(0, 500));
            const ignoredHeaders = ["profilmetni","profilhttpdurumu","webdurumu","webhttpdurumu","websonurl","websitesidigeradresler","taram tarihi","taramatarihi","profilbaslik"];
            for (const {i, h} of unknownHeaders) {
              const cell = String(row[i] ?? "").trim();
              if (!cell || i === emailI || ignoredHeaders.some(x => h.includes(x))) continue;
              if (cell.length > 1000) continue;
              notes.push(String(rows[headerRowIndex][i]).trim() + ": " + cell);
            }
            imported.push({
              id: crypto.randomUUID(), email, company: value("company"), phone: value("phone"),
              revenue: value("revenue"), provider: value("provider"), commission: value("commission"),
              website: value("website"), partner: "N Kolay", status: "",
              reason: "", notes: notes.join("\n"), reminder: "", reminderType: "Ara", sourceList: file.name
            });
          }
        }
      }
      if (!detectedSheets) throw new Error("Dosyada e-posta adresi içeren bir sütun veya satır bulamadım.");
      if (imported.length > 100000) throw new Error("Tek seferde en fazla 100.000 e-posta aktarılabilir.");
      setImporting(true);
      const matchResponse = await fetch("/api/sent-emails/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emails: [...fileSeen] }), signal: AbortSignal.timeout(120000) });
      const matchData = await matchResponse.json().catch(() => ({}));
      if (!matchResponse.ok) throw new Error(matchData.error || "Dosya CRM ile karşılaştırılamadı.");
      setImportPreview({
        file,
        records: imported,
        total: fileSeen.size,
        existingInCrm: matchData.existingInCrm,
        existingInSentList: matchData.previouslySent,
        newToCrm: matchData.newToCrm,
        repeatedInFile,
        invalid
      });
      notify("Liste kontrol edildi. Yükleme öncesi özeti inceleyin.");
    } catch (error) {
      notify(error?.message || "Dosya okunamadı. Excel veya CSV dosyasını kontrol edin.");
    } finally {
      setImporting(false);
    }
  };
  const confirmImport = async () => {
    if (!importPreview || importing) return;
    if (!importPreview.records.length) {
      setImportPreview(null);
      notify("Yeni firma bulunmadığı için CRM'e kayıt eklenmedi.");
      return;
    }
    setImporting(true);
    const createdRecords = [];
    const { file, records: imported } = importPreview;
    try {
      const chunkSize = 500;
      for (let offset = 0; offset < imported.length; offset += chunkSize) {
        const chunk = imported.slice(offset, offset + chunkSize);
        notify("Firma yükleniyor: " + Math.min(offset + chunk.length, imported.length).toLocaleString("tr-TR") + " / " + imported.length.toLocaleString("tr-TR"));
        const response = await fetch("/api/contacts/import", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ records: chunk }), signal: AbortSignal.timeout(120000)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Firma listesi içe aktarılamadı.");
        createdRecords.push(...(result.records || []));
      }
      const refreshedResponse = await fetch("/api/contacts", { cache: "no-store" });
      if (!refreshedResponse.ok) throw new Error("Yükleme tamamlandı ancak firma listesi yenilenemedi.");
      const refreshedRecords = await refreshedResponse.json();
      setRecords(refreshedRecords);
      if (createdRecords.length) setSelected(createdRecords[0].id);
      const existed = importPreview.existingInCrm + importPreview.existingInSentList + importPreview.repeatedInFile + Math.max(0, imported.length - importPreview.existingInCrm - createdRecords.length);
      let listHistorySaved = true;
      try { await registerUploadedList(file, imported.length, "Firma listesi", imported.map(record=>record.email)); }
      catch (historyError) { listHistorySaved = false; console.error("Upload list history save failed:", historyError); }
      setImportResult({ type: "Firma listesi", file: file.name, loaded: createdRecords.length, existed, invalid: importPreview.invalid });
      setImportPreview(null);
      notify(createdRecords.length.toLocaleString("tr-TR") + " firma yüklendi. " + existed.toLocaleString("tr-TR") + " kayıt zaten vardı veya tekrarlıydı; " + importPreview.invalid + " geçersiz adres atlandı." + (listHistorySaved ? "" : " Ancak dosya adı yükleme geçmişine kaydedilemedi."));
    } catch (error) {
      if (createdRecords.length) {
        setRecords(currentRecords => [...createdRecords, ...currentRecords.filter(r => !createdRecords.some(created => String(created.id) === String(r.id)))]);
        setImportResult({ type: "Firma listesi", file: file.name, loaded: createdRecords.length, existed: 0, invalid: importPreview.invalid });
        notify("Yükleme kısmen tamamlandı: " + createdRecords.length.toLocaleString("tr-TR") + " firma kaydedildi. Kalan kayıtlar yüklenemedi. Aynı dosyayı tekrar yüklediğinde kayıtlı firmalar tekrarlanmaz.");
      } else {
        notify(error?.message || "Firmalar CRM'e aktarılamadı.");
      }
    } finally {
      setImporting(false);
    }
  };
  const clearSentMailStatuses = async () => {
    if (!confirm('"Mail gönderildi" statüsündeki firmaların statüsü boşaltılacak. Firma bilgileri ve diğer statüler korunacak. Devam edilsin mi?')) return;
    setImporting(true);
    try {
      const response = await fetch("/api/contacts/clear-sent-status", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({confirm:true}) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Statüler temizlenemedi.");
      const refreshed = await fetch("/api/contacts", { cache:"no-store" });
      if (!refreshed.ok) throw new Error("Firma havuzu yenilenemedi.");
      const updatedRecords = await refreshed.json();
      setRecords(updatedRecords);
      setImportResult(null);
      notify(data.cleared.toLocaleString("tr-TR") + ' firmanın "Mail gönderildi" statüsü temizlendi. Diğer bilgiler ve statüler korundu.');
    } catch (error) {
      notify(error.message || "Statüler temizlenemedi.");
    } finally {
      setImporting(false);
    }
  };
  const importSentMailList = async (e) => {
    const input=e.currentTarget; const file=input.files?.[0]; if(!file) return; input.value="";
    setImporting(true); setSentImportLoading(true); setSentImportStage("Dosya okunuyor…");
    try {
      if(file.size>40*1024*1024) throw new Error("Dosya boyutu 40 MB sınırını aşıyor.");
      const buffer=await file.arrayBuffer();
      setSentImportStage("E-posta adresleri çıkarılıyor…");
      const workbook=XLSX.read(buffer,{type:"array",dense:true}); const emails=new Set();
      const pattern=/[A-Z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi;
      for(const name of workbook.SheetNames){const rows=XLSX.utils.sheet_to_json(workbook.Sheets[name],{header:1,defval:"",raw:false});for(const row of rows)for(const cell of row)(String(cell||"").match(pattern)||[]).forEach(v=>emails.add(v.toLowerCase()));}
      if(!emails.size) throw new Error("Dosyada e-posta adresi bulunamadı.");
      const emailList=[...emails];
      setSentImportStage(emailList.length.toLocaleString("tr-TR")+" e-posta CRM ile karşılaştırılıyor…");
      const response=await fetch("/api/sent-emails/preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({emails:emailList}),signal:AbortSignal.timeout(120000)});
      const data=await response.json().catch(()=>({})); if(!response.ok) throw new Error(data.error||"Liste CRM ile karşılaştırılamadı.");
      setSentImportPreview({file,emails:emailList,...data});
    } catch(error){notify(error?.message||"Gönderilen mail listesi okunamadı.");} finally{setImporting(false);setSentImportLoading(false);setSentImportStage("");}
  };
  const confirmSentImport = async () => {
    if(!sentImportPreview||importing) return; setImporting(true);
    try {
      const {file,emails}=sentImportPreview;
      const response=await fetch("/api/sent-emails/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({emails,source:file.name}),signal:AbortSignal.timeout(120000)});
      const data=await response.json().catch(()=>({})); if(!response.ok) throw new Error(data.error||"Gönderim listesi işlenemedi.");
      const refreshed=await fetch("/api/contacts",{cache:"no-store"}); if(!refreshed.ok) throw new Error("Firma havuzu yenilenemedi.");
      const updatedRecords=await refreshed.json(); setRecords(updatedRecords);
      await registerUploadedList(file,emails.length,"Mail gönderildi listesi",emails);
      setImportResult({type:"Mail gönderildi listesi",file:file.name,loaded:data.created||0,updated:data.marked||0,total:emails.length,existing:sentImportPreview.existingInCrm});
      setContactView("pool"); setStatusFilter("Tümü"); setQuery(""); setSentImportPreview(null);
      notify(emails.length.toLocaleString("tr-TR")+" e-posta işlendi. Yeni firma: "+(data.created||0).toLocaleString("tr-TR")+", CRM’de zaten bulunan: "+sentImportPreview.existingInCrm.toLocaleString("tr-TR")+". Mevcut statüler korundu; gönderim tarihleri güncellendi.");
    } catch(error){notify(error?.message||"Gönderilen mail listesi yüklenemedi.");} finally{setImporting(false);}
  };
  const exportCsv = () => { const cols=["email","company","phone","revenue","provider","commission","website","partner","status","reason","notes"]; const csv=[cols.join(";"),...records.map(r=>cols.map(c=>'"'+String(r[c]||"").replaceAll('"','""')+'"').join(";"))].join("\n"); const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"})); a.download="crm-firmalar.csv"; a.click(); URL.revokeObjectURL(a.href); };
  const exportAllPool = async () => {
    if (poolDownloadLoading) return;
    setPoolDownloadLoading(true);
    try {
      const response = await fetch("/api/contacts", { cache: "no-store" });
      const data = await response.json().catch(() => []);
      if (!response.ok || !Array.isArray(data)) throw new Error(data?.error || "Firma havuzu alınamadı.");
      if (!data.length) { notify("İndirilecek firma kaydı bulunamadı."); return; }
      const cols = ["company","email","phone","revenue","provider","commission","website","partner","status","reason","notes","sourceList","mailSentAt","reminder","reminderType"];
      const headers = ["Firma","E-posta","Telefon","Yıllık ciro","Ödeme kuruluşu","Komisyon oranı","Web sitesi","İş ortağı","Statü","Ret nedeni","Notlar","Kaynak liste","Mail gönderilme tarihi","Hatırlatma","Hatırlatma türü"];
      const escape = value => '"' + String(value ?? "").replaceAll('"','""') + '"';
      const csv = [headers.map(escape).join(";"), ...data.map(row => cols.map(col => escape(col === "mailSentAt" && row[col] ? new Date(row[col]).toLocaleString("tr-TR") : row[col] || "")).join(";"))].join("\n");
      const blobUrl = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a"); link.href = blobUrl; link.download = "tum-firma-havuzu.csv"; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(blobUrl);
      notify(data.length.toLocaleString("tr-TR") + " firma kaydı indirildi.");
    } catch (error) { notify(error.message || "Firma havuzu indirilemedi."); }
    finally { setPoolDownloadLoading(false); }
  };
  const exportStatusContacts = () => {
    const selected=records.filter(r=>String(r.status||"").trim()!=="");
    if(!selected.length){notify("Dışa aktarılacak statülü firma bulunamadı.");return;}
    const cols=["company","email","status","phone","revenue","provider","commission","website","partner","reason","notes","mailSentAt"];
    const headers=["Firma","E-posta","Statü","Telefon","Ciro","Ödeme kuruluşu","Komisyon oranı","Web sitesi","İş ortağı","Ret nedeni","Notlar","Mail gönderilme tarihi"];
    const escape=value=>'"'+String(value??"").replaceAll('"','""')+'"';
    const csv=[headers.map(escape).join(";"),...selected.map(row=>cols.map(col=>escape(col==="mailSentAt"&&row[col]?new Date(row[col]).toLocaleString("tr-TR"):row[col]||"")).join(";"))].join("\\n");
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));a.download="statu-olan-firmalar.csv";a.click();URL.revokeObjectURL(a.href);
    notify(selected.length.toLocaleString("tr-TR")+" statülü firma dışa aktarıldı.");
  };
  const checkFirmPool = async () => {
    setPoolDiagnosticsLoading(true);
    try {
      const response = await fetch("/api/contacts/diagnostics", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Firma havuzu kontrol edilemedi.");
      setPoolDiagnostics(data);
    } catch (error) {
      notify(error.message || "Firma havuzu kontrol edilemedi.");
    } finally {
      setPoolDiagnosticsLoading(false);
    }
  };
  const exportUnsentEmails = async () => {
    try {
      const response = await fetch("/api/contacts", { cache:"no-store" });
      const freshRecords = await response.json().catch(() => []);
      if (!response.ok) throw new Error(freshRecords.error || "Firma havuzu güncellenemedi.");
      setRecords(freshRecords);
      const validRecords = freshRecords.filter(r => {
        const email = String(r.email || "").trim().toLowerCase();
        const parts = email.split("@");
        return parts.length === 2 && parts[0].length > 0 && parts[1].includes(".") && !email.includes(" ");
      });
      const unsent = validRecords.filter(r => !String(r.status || "").trim());
      if (!unsent.length) {
        notify("Güncel firma havuzu: "+freshRecords.length.toLocaleString("tr-TR")+", geçerli e-posta: "+validRecords.length.toLocaleString("tr-TR")+". Boş statülü firma bulunamadı.");
        return;
      }
      const cols=[
        ["Firma adı","company"],["E-posta","email"],["Statü","status"],["Telefon","phone"],["Yıllık ciro","revenue"],
        ["Ödeme kuruluşu","provider"],["Komisyon oranı","commission"],["Web sitesi","website"],
        ["İş ortağı","partner"],["Eklendiği liste","sourceList"]
      ];
      const escapeCsv = value => '"'+String(value ?? "").replace(/"/g,'""').replace(/[\r\n]+/g," ")+'"';
      const csv=[cols.map(([label])=>escapeCsv(label)).join(";"),...unsent.map(r=>cols.map(([,key])=>escapeCsv(key==="status" ? "Mail gönderilmedi" : r[key])).join(";"))].join("\r\n");
      const url=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));
      const a=document.createElement("a"); a.href=url; a.download="mail-gonderilmeyen-firmalar.csv"; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      notify("Güncel firma havuzundan "+unsent.length.toLocaleString("tr-TR")+" boş statülü firma indirildi.");
    } catch(error) { notify(error.message || "Liste dışa aktarılamadı."); }
  };
  const remove = () => { if (!current) return; setDeleteConfirmOpen(true); };
  const confirmRemove = async () => { if (!current) return; const next = records.filter(r => r.id !== current.id); const saved = await save(next); if (!saved) return; setSelected(next[0]?.id ?? null); setDetailOpen(false); setDeleteConfirmOpen(false); notify("Kayıt silindi."); };
  const login = async (e) => {
    e.preventDefault(); setAuthError("");
    try {
      const response = await fetch("/api/auth/login", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({password:loginPassword}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Giriş yapılamadı.");
      const listResponse = await fetch("/api/contacts", { cache: "no-store" });
      const list = await listResponse.json().catch(() => ({}));
      if (!listResponse.ok || !Array.isArray(list)) throw new Error(list.error || "Firma listesi yüklenemedi.");
      setRecords(list);
      setSelected(current => list.some(r => String(r.id) === String(current)) ? current : (list[0]?.id ?? null));
      setAuthenticated(true);
      setLoginPassword("");
    } catch (error) { setAuthError(error.message || "Giriş başarısız."); }
  };
  const logout = async () => { await fetch("/api/auth/logout",{method:"POST"}); setAuthenticated(false); setRecords([]); };
  const nav = [{id:"overview",label:"Genel Bakış",icon:LayoutDashboard},{id:"inbox",label:"Gelen Kutusu",icon:Mail},{id:"emailTracking",label:"E-posta takibi",icon:Activity},{id:"reminders",label:"Hatırlatmalar",icon:CalendarClock},{id:"turnover",label:"Ciro Takip",icon:Wallet},{id:"lists",label:"Listeler",icon:FileSpreadsheet},{id:"settings",label:"Ayarlar",icon:Settings2}];
  if (authLoading) return <div className="login-page"><div className="login-card"><div className="brand-mark"><Activity size={19}/></div><h1>Salesdesk CRM</h1><p>Güvenli oturum hazırlanıyor…</p></div></div>;
  if (!authenticated) return <div className="login-page"><form className="login-card" onSubmit={login}><div className="brand-mark"><Activity size={19}/></div><h1>Salesdesk CRM</h1><p>Devam etmek için yönetici şifrenizi girin.</p><label className="field"><span>Yönetici şifresi</span><input type="password" autoComplete="current-password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} required autoFocus /></label>{authError&&<div className="auth-error">{authError}</div>}<button className="btn btn-primary" type="submit">Giriş yap</button></form></div>;
  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark"><Activity size={19}/></div><span>sales<span className="brand-light">desk</span></span><span className="brand-tag">CRM</span></div>
      <button className="mobile-toggle icon-btn" onClick={()=>setMobileMenu(!mobileMenu)}><Menu size={20}/></button>
      <nav className={mobileMenu?"main-nav show":"main-nav"}>{nav.map(n=><button key={n.id} className={activeTab===n.id?"nav-item active":"nav-item"} onClick={()=>{navigateTab(n.id);setMobileMenu(false);}}><n.icon size={17}/>{n.label}</button>)}</nav>
      <div className="top-actions"><button className="icon-btn" title="Ayarlar" onClick={()=>navigateTab("settings")}><Settings2 size={18}/></button><button className="icon-btn" title="Yardım"><CircleHelp size={18}/></button><button className="icon-btn notification" title="Bildirimler" onClick={()=>setNotificationOpen(v=>!v)}><Bell size={18}/>{unreadNotificationCount>0&&<i/>}{unreadNotificationCount>0&&<span className="notification-count">{unreadNotificationCount}</span>}</button><button className="avatar avatar-button" title="Çıkış yap" onClick={logout}>SA</button></div>
    </header>
    {notificationOpen&&<div className="notification-popover"><div className="notification-popover-head"><b>Bugünün Bildirimleri</b><button className="icon-btn" onClick={()=>setNotificationOpen(false)}><X size={16}/></button></div>{todayContactReminders.length?todayContactReminders.map(n=><button className="notification-popover-row" key={n.id} onClick={()=>markNotificationRead(n)}><b>{n.company||n.email}</b><span>{new Date(n.reminder).toLocaleString("tr-TR")} · {n.reminderType||"Takip"}</span></button>):<div className="notification-empty">Bugün için bildirim yok.</div>}</div>}
    <main className="main-content">
      <div className="page-heading"><div><div className="eyebrow">SATIŞ YÖNETİMİ <span>/</span> {activeTab==="contacts"?"FİRMA LİSTESİ":activeTab==="inbox"?"GELEN KUTUSU":activeTab==="emailTracking"?"E-POSTA TAKİBİ":activeTab==="reminders"?"HATIRLATMALAR":activeTab==="lists"?"YÜKLENEN LİSTELER":activeTab==="settings"?"AYARLAR":"GENEL BAKIŞ"}</div><h1>{activeTab==="contacts"?"Firma ara":activeTab==="inbox"?"Gelen Kutusu":activeTab==="emailTracking"?"E-posta takibi":activeTab==="reminders"?"Hatırlatmalar":activeTab==="lists"?"Yüklenen listeler":activeTab==="settings"?"Ayarlar":"Genel Bakış"}</h1><p>Satış fırsatlarını ve firma ilişkilerini tek yerden yönetin.</p></div><div className="heading-actions">{activeTab==="contacts"&&<button className="btn btn-primary" onClick={openNew}><Plus size={17}/> Yeni kayıt</button>}</div></div>
      {activeTab==="overview" ? <section className="stats-grid overview-actions-grid">
        <form className="stat-card overview-action-card overview-search-card" onSubmit={e=>{e.preventDefault();const term=query.trim().toLocaleLowerCase("tr-TR");if(!term){notify("Aramak için firma adı, e-posta veya telefon girin.");return;}const matches=searchIndex.filter(item=>item.haystack.includes(term)).map(item=>item.record);if(!matches.length){setSearchMatches([]);setShowSearchResults(false);notify("Eşleşen firma bulunamadı.");}else if(matches.length===1){setShowSearchResults(false);openContactCard(matches[0]);}else{setSearchMatches(matches);setShowSearchResults(true);}}}>
          <div className="stat-top"><span>Firma ara</span><span className="stat-icon violet"><Search size={17}/></span></div>
          <div className="overview-action-search"><Search size={15}/><input value={query} onChange={e=>{setQuery(e.target.value);setShowSearchResults(false);}} placeholder="Firma adı, e-posta veya telefon" aria-label="Firma ara"/></div>
          <div className="overview-search-footer"><small>Firma kayıtlarında arama yapın</small><button className="overview-card-submit" type="submit">Ara <ChevronRight size={13}/></button></div>{showSearchResults&&query.trim()&&<div className="overview-search-results">{searchMatches.map(r=><button type="button" className="overview-search-result" key={r.id} onClick={()=>{setShowSearchResults(false);openContactCard(r);}}><span><b>{r.company||"Firma adı yok"}</b><small>{r.email}</small></span><ChevronRight size={15}/></button>)}</div>}
        </form>
        <button type="button" className="stat-card overview-action-card" onClick={openNew}><div className="stat-top"><span>Kişi ekle</span><span className="stat-icon blue"><Plus size={17}/></span></div><strong><Users size={22}/></strong><small>Yeni firma / kişi kaydı oluşturun</small></button>
        <button type="button" className={"stat-card overview-action-card"+(todayContactReminders.length>0?" has-today-alert":"")} onClick={()=>navigateTab("reminders")}><div className="stat-top"><span>Hatırlatmalar</span><span className="stat-icon orange"><Bell size={17}/></span></div><strong>{counts.reminders}</strong><small>{todayContactReminders.length>0?"Bugün bildiriminiz var":"Planlanmış takip işlemleri"}</small></button>
      </section> : <section className="stats-grid">
        <div className="stat-card"><div className="stat-top"><span>Toplam kayıt</span><span className="stat-icon violet"><Users size={17}/></span></div><strong>{counts.total}</strong><small>CRM’deki tüm firma kayıtları</small></div>
        <div className="stat-card"><div className="stat-top"><span>Firma havuzu</span><span className="stat-icon blue"><Building2 size={17}/></span></div><strong>{counts.pool}</strong><small>Statüsü boş olan firmalar</small></div>
        <div className="stat-card"><div className="stat-top"><span>Teklif iletildi</span><span className="stat-icon violet"><Mail size={17}/></span></div><strong>{counts.offered}</strong><small>Geri dönüş bekleniyor</small></div>
        <div className="stat-card"><div className="stat-top"><span>Aktif müşteriler</span><span className="stat-icon green"><Check size={17}/></span></div><strong>{counts.active}</strong><small>Aktif iş ortaklıkları</small></div>
        <div className="stat-card"><div className="stat-top"><span>Hatırlatmalar</span><span className="stat-icon orange"><Bell size={17}/></span></div><strong>{counts.reminders}</strong><small>Planlanmış takip işlemi</small></div>
      </section>}
      {activeTab==="emailTracking" ? <section className="reminders-panel"><div className="panel-head"><div><h2>E-posta hareketleri</h2><span>Gönderimler, hatırlatmalar, yanıtlar ve teslimat hataları</span></div><div style={{display:"flex",gap:8}}><button className="btn btn-primary btn-small" onClick={()=>openMailComposer()}><Mail size={14}/> E-posta gönder</button><button className="btn btn-secondary btn-small" onClick={loadEmailActivities} disabled={activitiesLoading}><Activity size={14}/> Yenile</button></div></div><div className="filter-row"><label><ListFilter size={14}/><select value={activityFilter} onChange={e=>setActivityFilter(e.target.value)}><option value="all">Tüm kategoriler</option><option value="sent">Gönderilenler</option><option value="reminder_sent">Hatırlatma gönderilenler</option><option value="reply_received">Dönüş yapanlar</option><option value="delivery_error">Hatalı / yanlış adres</option></select></label></div>{activitiesLoading?<div className="empty-state">E-posta hareketleri yükleniyor…</div>:emailActivities.filter(a=>activityFilter==="all"||a.type===activityFilter).length?emailActivities.filter(a=>activityFilter==="all"||a.type===activityFilter).map(a=><div className="reminder-row" key={a.id}><div className="reminder-icon"><Mail size={18}/></div><div className="reminder-copy"><b>{a.company||a.email}</b><span>{({sent:"Gönderilenler",reminder_sent:"Hatırlatma gönderilenler",reply_received:"Dönüş yapanlar",delivery_error:"Hatalı / yanlış adres"})[a.type]||a.type} · {a.subject||"Konu belirtilmedi"}</span>{a.details&&<small>{a.details}</small>}</div><strong>{new Date(a.occurredAt).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})}</strong></div>):<div className="empty-state"><Mail size={28}/><b>Bu kategoride hareket yok</b><span>Firma detayından gönderim kaydı ekleyebilir veya gelen kutusunda yanıtları eşleştirebilirsiniz.</span></div>}</section> : activeTab==="settings" ? <section className="reminders-panel"><div className="panel-head"><div><h2>E-posta bağlantısı</h2><span>Gelen kutusu bağlantı ayarları</span></div><button className="btn btn-primary" onClick={()=>setMailTestOpen(true)}><Mail size={16}/> Bağlantıyı yapılandır / test et</button></div><div className="mail-server-note"><b>IMAP sunucusu</b><span>pm.paynkolay.com.tr · 993 · SSL/TLS</span></div><p className="mail-privacy-note">E-posta kullanıcı bilgileri bağlantı testi ekranında girilir. Parola kalıcı olarak kaydedilmez.</p></section> : activeTab==="lists" ? <section className="reminders-panel lists-panel"><div className="panel-head"><div><h2>Listeler</h2><span>Firma ve gönderildi listelerini buradan yönetin.</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><label className="btn btn-secondary btn-small file-input-label"><Upload size={15}/>Liste yükle<input ref={fileRef} type="file" accept=".csv,.txt,.xlsx,.xls" disabled={importing} onChange={importFile} aria-label="Firma listesi dosyası seç"/></label><label className="btn btn-secondary btn-small file-input-label"><Mail size={15}/>Gönderildi listesi<input ref={sentFileRef} type="file" accept=".csv,.txt,.xlsx,.xls" disabled={importing} onChange={importSentMailList} aria-label="Gönderildi listesi dosyası seç"/></label><button className="btn btn-secondary btn-small" onClick={exportAllPool} disabled={poolDownloadLoading}><Download size={15}/>{poolDownloadLoading?"Havuz hazırlanıyor…":"Tüm havuzu indir"}</button><button className="btn btn-primary btn-small" onClick={exportUnsentEmails}><Download size={15}/>Mail gönderilmeyenleri indir</button><button className="btn btn-secondary btn-small" onClick={exportStatusContacts}><Download size={15}/>Statülü firmaları indir</button><strong>{uploadedLists.length} liste</strong></div>
</div><div className="mail-server-note" style={{marginBottom:16}}>
  <b>Dosyaya göre CRM firmalarını eşleştir</b>
  <span>Excel veya CSV dosyasındaki e-posta adresleri CRM veritabanıyla doğrudan karşılaştırılır. Bu işlem yalnızca rapor üretir; hiçbir kayıt silmez veya değiştirmez.</span>
  <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginTop:10}}>
    <label className="btn btn-secondary btn-small file-input-label"><Upload size={15}/>Silinecek listeyi kontrol et<input ref={deleteListFileRef} type="file" accept=".xlsx,.xls,.csv" disabled={deletePreviewLoading} onChange={event=>previewDeleteList(event.target.files?.[0])}/></label>
    {deletePreviewLoading&&<span>Dosya CRM ile karşılaştırılıyor…</span>}
  </div>
  {deletePreview&&<div style={{marginTop:14}}>
    <b>Önizleme · {deletePreview.fileName}</b>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,marginTop:10}}>
      {[["Dosyadaki benzersiz e-posta",deletePreview.inputEmails],["CRM'de eşleşen e-posta",deletePreview.matchedEmails],["Eşleşen CRM firma kaydı",deletePreview.matchedContacts],["CRM'de bulunamayan",deletePreview.notFound]].map(([label,value])=><div className="stat-card" key={label} style={{padding:12}}><small>{label}</small><strong style={{display:"block",fontSize:22,marginTop:6}}>{Number(value).toLocaleString("tr-TR")}</strong></div>)}
    </div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:14}}>
      <button className="btn btn-secondary btn-small" onClick={()=>toggleDeleteGroup(true)}>Tüm statüsü boş olanları seç</button>
      <button className="btn btn-secondary btn-small" onClick={()=>toggleDeleteGroup(false)}>Diğer statüleri seç</button>
      <button className="btn btn-secondary btn-small" onClick={()=>setDeleteSelectedIds([])}>Seçimi temizle</button>
      <strong style={{marginLeft:"auto"}}>{deleteSelectedIds.length.toLocaleString("tr-TR")} firma seçildi</strong>
    </div>
    <div className="form-grid" style={{marginTop:12}}>
      <div className="mail-server-note"><b>Statüsü boş olan kayıt</b><span>{(deletePreview.matches||[]).filter(row=>!String(row.status||"").trim()).length.toLocaleString("tr-TR")} firma</span></div>
      <div className="mail-server-note"><b>Diğer statülerdeki kayıt</b><span>{(deletePreview.matches||[]).filter(row=>!!String(row.status||"").trim()).length.toLocaleString("tr-TR")} firma</span></div>
    </div>
    {!(deletePreview.matches||[]).length&&<div className="empty-state">Dosyadaki e-postalarla eşleşen CRM firması bulunamadı.</div>}
    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginTop:12}}>
      <button className="btn btn-danger" disabled={!deleteSelectedIds.length||deleteBusy} onClick={deleteSelectedContacts}><Trash2 size={15}/>{deleteBusy?"Siliniyor…":"Seçilen "+deleteSelectedIds.length.toLocaleString("tr-TR")+" firmayı sil"}</button>
      <small>Yalnızca seçtiğin CRM kayıtları silinir. Dosyada olup CRM'de bulunmayan adresler etkilenmez.</small>
    </div>
    <small style={{display:"block",marginTop:12}}>Kontrol zamanı: {new Date(deletePreview.checkedAt).toLocaleString("tr-TR")} · Silme işlemi yalnızca sen onayladıktan sonra yapılır.</small>
  </div>}
</div>{poolDiagnostics&&<div className="mail-server-note" style={{marginBottom:16}}><b>Firma havuzu kontrolü · {new Date(poolDiagnostics.checkedAt).toLocaleString("tr-TR")}</b><span>Toplam kayıt: {poolDiagnostics.total.toLocaleString("tr-TR")} · Firma havuzu: {poolDiagnostics.firmPool.toLocaleString("tr-TR")}</span><span>Statüsü boş: {poolDiagnostics.blankStatus.toLocaleString("tr-TR")} · Geçerli e-postalı, statüsü boş: {poolDiagnostics.validUnsent.toLocaleString("tr-TR")}</span><span>Geçersiz e-posta: {poolDiagnostics.invalidEmail.toLocaleString("tr-TR")} · Tekrarlı e-posta satırı: {poolDiagnostics.duplicateEmailRows.toLocaleString("tr-TR")}</span></div>}{importResult&&<div className="mail-server-note" style={{marginBottom:16}}><b>Son yükleme sonucu · {importResult.file}</b><span>{importResult.type==="Firma listesi" ? (importResult.loaded+" firma yüklendi · "+importResult.existed+" firma zaten vardı · "+importResult.invalid+" geçersiz adres atlandı") : (importResult.total+" e-posta işlendi · "+importResult.loaded+" yeni firma eklendi · "+(importResult.existing||0)+" CRM’de zaten vardı · "+importResult.updated+" mevcut firma güncellendi")}</span></div>}{listsLoading?<div className="empty-state">Listeler yükleniyor…</div>:uploadedLists.length?uploadedLists.map(item=><div className="reminder-row" key={item.id}><div className="reminder-icon"><FileSpreadsheet size={18}/></div><div className="reminder-copy"><b>{item.name}</b><span>{item.listType} · {Number(item.personCount).toLocaleString("tr-TR")} kişi</span></div><strong>{new Date(item.uploadedAt).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})}</strong><button className="btn btn-secondary btn-small" onClick={()=>deleteUploadedList(item.id)}><Trash2 size={15}/> Sil</button></div>):<div className="empty-state"><FileSpreadsheet size={28}/><b>Henüz yüklenen liste yok</b><span>Firma listeleri ve mail gönderildi listeleri burada saklanır.</span></div>}</section> : activeTab==="inbox" ? <section className="inbox-workspace">
        <div className="inbox-list-panel">
          <div className="panel-head"><div><h2>Gelen e-postalar</h2><span>{mailMessages.length} mesaj · Son 50 e-posta</span></div><button className="btn btn-secondary btn-small" onClick={()=>loadInbox(true)} disabled={mailLoading}><Activity size={14}/> Yenile</button></div>
          {mailLoading && <div className="empty-state"><Activity size={24}/><b>Gelen kutusu yükleniyor…</b></div>}
          {!mailLoading && mailError && <div className="inbox-error">{mailError}<button className="btn btn-secondary btn-small" onClick={loadInbox}>Tekrar dene</button></div>}
          {!mailLoading && !mailError && mailMessages.length===0 && <div className="empty-state"><Mail size={25}/><b>Gelen e-posta bulunamadı</b></div>}
          <div className="inbox-message-list">{mailMessages.map((m,i)=><button key={m.uid||i} className={"inbox-message-row "+(m.unread?"unread":"")} onClick={()=>openInboxMessage(m)}><span className="inbox-unread-dot"/><span className="inbox-message-copy"><b>{typeof m.from === "string" ? m.from : (Array.isArray(m.from) ? m.from.map(v => v.address).filter(Boolean).join(", ") : (m.from?.text || m.from?.value?.map(v => v.address).filter(Boolean).join(", ") || m.from?.address || "")) || "Gönderen bilinmiyor"}</b><strong>{m.subject || "(Konu yok)"}</strong><small>{m.date ? new Date(m.date).toLocaleString("tr-TR",{dateStyle:"short",timeStyle:"short"}) : ""}</small>{(() => { const status = getSenderStatusLabel(m.from); const waiting = status === "Kayıt yok" || status === "Toplu mail gönderildi"; return <small className={"mail-record-status " + (waiting ? "missing" : "exists")}>{status}</small>; })()}</span></button>)}</div>
        </div>
        <div className="inbox-detail-panel">
          {mailDetailLoading ? <div className="empty-state"><Activity size={24}/><b>E-posta açılıyor…</b></div> : openedMail ? <><div className="inbox-detail-head"><div><span className="eyebrow">E-POSTA DETAYI</span><h2>{openedMail.subject || "(Konu yok)"}</h2></div><button className="btn btn-secondary btn-small" onClick={()=>setOpenedMail(null)}>Kapat</button></div><div className="inbox-meta"><div><b>Kimden</b><span>{typeof openedMail.from === "string" ? openedMail.from : (Array.isArray(openedMail.from) ? openedMail.from.map(v => v.address).filter(Boolean).join(", ") : (openedMail.from?.text || openedMail.from?.value?.map(v => v.address).filter(Boolean).join(", ") || openedMail.from?.address || "")) || "—"}</span></div><div><b>Kime</b><span>{typeof openedMail.to === "string" ? openedMail.to : (openedMail.to?.text || openedMail.to?.value?.map(v => [v.name, v.address].filter(Boolean).join(" ")).join(", ") || openedMail.to?.address || "—")}</span></div><div><b>Tarih</b><span>{openedMail.date ? new Date(openedMail.date).toLocaleString("tr-TR") : "—"}</span></div></div>{(() => { const email = extractEmailAddress(openedMail.from); const match = getSenderRecord(email); const status = getSenderStatusLabel(email); const missing = status === "Kayıt yok"; return <div className="mail-record-check"><div><span className={"mail-record-pill " + (missing ? "missing" : "exists")}>{status}</span>{match && <div className="mail-customer-card"><b>{match.company || "Firma adı eklenmedi"}</b><span>{match.email}</span>{match.phone && <span>Telefon: {match.phone}</span>}{match.revenue && <span>Ciro: {match.revenue}</span>}{match.provider && <span>Ödeme kuruluşu: {match.provider}</span>}{match.commission && <span>Komisyon: {match.commission}%</span>}{match.partner && <span>İş ortağı: {match.partner}</span>}</div>}</div>{email && (match ? <button type="button" className="btn btn-primary btn-small" onClick={() => openContactCard(match)}><Pencil size={14}/> Müşteri kartını aç</button> : <button className="btn btn-primary btn-small" onClick={() => openNewFromEmail(email)}><Plus size={14}/> Kayıt oluştur</button>)}</div>; })()}<div className="inbox-body">{openedMail.text || openedMail.html || openedMail.body || "Bu e-posta için metin içeriği bulunamadı."}</div></> : <div className="empty-state"><Mail size={30}/><b>Bir e-posta seçin</b><span>Mesajın içeriği burada görüntülenecek.</span></div>}
        </div>
      </section> : activeTab==="turnover" ? <section className="turnover-panel">
        <div className="turnover-toolbar"><div><h2>Ciro listesi yükle</h2><p>Aylık rapor dosyasını yükleyin. Aynı firmaya ait POS profilleri tek firma altında toplanır.</p></div><label className="file-input-label btn btn-primary" aria-label="Ciro Excel dosyası seç">{turnoverUploading?<Activity size={16} className="spin"/>:<Upload size={16}/>} {turnoverUploading?"Yükleniyor…":"Excel yükle"}<input ref={turnoverFileRef} type="file" accept=".xlsx,.xls" disabled={turnoverUploading} onChange={importTurnoverFile} aria-label="Ciro Excel dosyası seç"/></label></div>
        <div className="turnover-period"><button className="btn btn-secondary" onClick={loadTurnover} disabled={turnoverLoading}>{turnoverLoading?"Yenileniyor…":"Listeyi yenile"}</button></div>
        {unmatchedTurnoverMembers.length>0&&<div className="mail-test-result error" role="alert"><b>Bu üye işyeri numaraları sistemde kayıtlı değildir. Lütfen ilgili müşteri kartlarını güncelleyin.</b><ul>{unmatchedTurnoverMembers.map(item=><li key={item.memberNo}>{item.memberNo}</li>)}</ul></div>}

        {turnoverData.uploads?.[0]&&<p className="turnover-meta">Son dosya yükleme tarihi: {new Date(turnoverData.uploads[0].uploaded_at).toLocaleString("tr-TR")} · Dosya: {turnoverData.uploads[0].file_name} · Rapor dönemi {String(turnoverData.uploads[0].period_start).slice(0,10)} – {String(turnoverData.uploads[0].period_end).slice(0,10)}</p>}
        {turnoverData.comparison?.hasPrevious&&<div className="turnover-comparison"><b>{turnoverData.comparison.days===0?"Aynı gün karşılaştırması":String(turnoverData.comparison.days)+" günlük ciro"}</b><span>Önceki dosya: {new Date(turnoverData.comparison.previousDate).toLocaleString("tr-TR")} · Son dosya: {new Date(turnoverData.comparison.latestDate).toLocaleString("tr-TR")}</span><strong>Toplam ciro farkı: {((turnoverData.entries||[]).reduce((sum,row)=>sum+row.amount,0)-(turnoverData.previousEntries||[]).reduce((sum,row)=>sum+row.amount,0)).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})} ₺</strong></div>}
        <div className="turnover-stats"><div className="stat-card"><span>Listelenen firma</span><strong>{records.filter(r=>String(r.nkolayMemberNo||"").trim()).length}</strong></div><div className="stat-card"><span>Son dosya toplam cirosu</span><strong>{(turnoverData.entries||[]).reduce((n,r)=>n+r.amount,0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></div><div className="stat-card"><span>Toplam hakediş</span><strong>{(turnoverData.entries||[]).reduce((n,r)=>n+r.amount*r.payoutRate/100,0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></div></div>
        <div className="turnover-table-wrap"><table className="turnover-table"><thead><tr><th>Firma ünvanı</th><th>Üye İşyeri No</th><th>Web sitesi</th><th>Son dosya cirosu</th><th>Önceki dosya cirosu</th><th>{turnoverData.comparison?.hasPrevious?String(turnoverData.comparison.days||0)+" günlük ciro farkı":"Ciro farkı"}</th><th>Hakediş oranı</th><th>Hakediş tutarı</th></tr></thead><tbody>{records.filter(r=>String(r.nkolayMemberNo||"").trim()).map(contact=>{const row=(turnoverData.entries||[]).find(item=>item.contactId===contact.id);const amount=Number(row?.amount)||0;const previousAmount=Number((turnoverData.previousEntries||[]).find(item=>String(item.memberNo).trim()===String(contact.nkolayMemberNo).trim())?.amount)||0;const difference=amount-previousAmount;const payoutRate=Number(String(contact.payoutRate||row?.payoutRate||"").replace(",","."))||0;return <tr key={contact.id}><td className="turnover-company-cell"><div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><b>{contact.company||"Firma adı yok"}</b><button type="button" className="btn btn-secondary btn-small" onClick={()=>openContactCard(contact)}>Firma kartı</button></div></td><td>{contact.nkolayMemberNo}</td><td>{contact.website?<a href={contact.website.startsWith("http")?contact.website:"https://"+contact.website} target="_blank" rel="noreferrer">{contact.website}</a>:"—"}</td><td>{amount.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>{turnoverData.comparison?.hasPrevious?previousAmount.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2}):"—"}</td><td className="turnover-payout">{turnoverData.comparison?.hasPrevious?(difference<0?"−":"+")+Math.abs(difference).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2}):"—"}</td><td>%{payoutRate.toLocaleString("tr-TR",{maximumFractionDigits:2})}</td><td className="turnover-payout">{(amount*payoutRate/100).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})}</td></tr>})}</tbody></table>{!records.some(r=>String(r.nkolayMemberNo||"").trim())&&<div className="empty-state"><FileSpreadsheet size={28}/><b>Üye işyeri numarası kayıtlı firma bulunamadı</b><span>CRM firma kartlarına üye işyeri numarası eklendiğinde burada otomatik listelenecek.</span></div>}</div>
      </section> : activeTab==="contacts" ? <section className={statusFilter!=="Tümü"?"workspace workspace-detail-only status-workspace-grid":"workspace workspace-detail-only"}>{statusFilter!=="Tümü"&&<div className="status-results-panel"><div className="status-results-heading"><div><h2>{statusFilter}</h2><span>{filtered.length} firma bulundu</span></div><button className="btn btn-secondary btn-small" onClick={()=>{setStatusFilter("Tümü");setSelected(null);}}>Filtreyi temizle</button></div>{filtered.length?filtered.map(r=><button type="button" className="status-result-row" key={r.id} onClick={()=>{setSelected(r.id);setDetailOpen(true);}}><span className="status-result-company"><b>{r.company||"Firma adı yok"}</b><small>{r.email}</small></span><span className="status-result-meta">{r.phone||"Telefon yok"}</span><ChevronRight size={17}/></button>):<div className="empty-state compact">Bu statüde firma bulunamadı.</div>}</div>}<div className={statusFilter!=="Tümü" ? (detailOpen ? "detail-inline-panel open" : "detail-inline-panel") : (detailOpen ? "detail-overlay open" : "detail-overlay")} onMouseDown={e=>{if(statusFilter==="Tümü"&&e.target===e.currentTarget)closeContactCard();}}><div className="detail-panel">{current?<><div className="detail-head"><div><div className="detail-kicker">FİRMA DETAYI</div><h2>{current.company||"Firma adı eklenmedi"}</h2><span className="email-line"><Mail size={14}/>{current.email}</span></div><div className="detail-actions"><button className="icon-btn" onClick={()=>openEdit(current)} title="Düzenle"><Pencil size={17}/></button><button className="icon-btn" onClick={remove} title="Sil"><Trash2 size={17}/></button><button className="icon-btn" title="Kapat" onClick={closeContactCard}><X size={18}/></button></div></div>
          <div className="detail-status"><div><span className="field-label">FİRMA STATÜSÜ</span><div className="status-select-wrap"><span className={"status-pill "+statusClass(current.status)}>{current.status||"Statü seçilmedi"}</span><ChevronDown size={14}/><select aria-label="Firma statüsü" value={current.status||""} onChange={e=>updateContactStatus(current,e.target.value)}><option value="">Statü seçilmedi</option>{STATUSES.map(st=><option key={st} value={st}>{st}</option>)}</select></div></div><div><span className="field-label">İŞ ORTAĞI</span><strong className="partner-value">{current.partner||"—"}</strong></div></div>
          {current.status==="Teklif reddedildi"&&<div className="reason-box"><span className="field-label">RED NEDENİ</span><select aria-label="Red nedeni" value={current.reason||""} onChange={e=>updateContactReason(current,e.target.value)}><option value="">Neden seçin</option>{REASONS.map(x=><option key={x}>{x}</option>)}</select><span className="field-label">MAIL TARİHİ (İSTEĞE BAĞLI)</span><input aria-label="Red mail tarihi" type="date" value={current.rejectionMailDate ? String(current.rejectionMailDate).slice(0,10) : ""} onChange={e=>updateContactReason(current,current.reason||"",e.target.value)}/></div>}
          <div className="detail-section"><div className="section-title"><h3>Firma bilgileri</h3><div style={{display:"flex",gap:8}}><button className="btn btn-secondary btn-small" onClick={()=>openMailComposer(current)}><Mail size={13}/> E-posta gönder</button><button onClick={()=>openEdit(current)}>Düzenle <Pencil size={13}/></button></div></div><div className="info-grid"><Info icon={Phone} label="Telefon" value={current.phone}/><Info icon={Wallet} label="Yıllık ciro" value={current.revenue}/><Info icon={Building2} label="Mevcut ödeme kuruluşu" value={current.provider}/><Info icon={Activity} label="Komisyon oranı" value={current.commission?current.commission+"%":""}/><Info icon={Globe2} label="Web sitesi" value={current.website} link/><Info icon={Wallet} label="N Kolay Üye İşyeri No" value={current.nkolayMemberNo}/><Info icon={Activity} label="Hakediş Oranı" value={current.payoutRate?current.payoutRate+"%":""}/><Info icon={CalendarClock} label="Mail gönderilme tarihi" value={current.mailSentAt ? new Date(current.mailSentAt).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"}) : ""}/><Info icon={FileSpreadsheet} label="Eklendiği liste" value={current.sourceList || "Manuel kayıt"}/></div></div>
          <div className="detail-section notes-section"><div className="section-title"><h3>Görüşme notları</h3><button onClick={()=>openEdit(current)}>Not ekle <Plus size={14}/></button></div><p>{current.notes||"Henüz not eklenmemiş."}</p></div>
          <div className="detail-section"><div className="section-title" style={{marginTop:18}}><h3>Gelen e-postalar ({relatedIncomingEmails.length})</h3><div style={{display:"flex",gap:8}}>{relatedIncomingEmails.length>5&&<button className="btn btn-secondary btn-small" onClick={()=>setShowAllRelatedEmails(v=>!v)}>{showAllRelatedEmails?"Son 5":"Tümü"}</button>}<button className="btn btn-secondary btn-small" onClick={loadInbox} disabled={mailLoading}><Activity size={13}/> Yenile</button></div></div>{mailLoading?<div className="empty-state">Gelen e-postalar yükleniyor…</div>:mailError?<div className="inbox-error">{mailError}<button className="btn btn-secondary btn-small" onClick={loadInbox}>Tekrar dene</button></div>:relatedIncomingEmails.length?visibleRelatedIncomingEmails.map((message,i)=><div className="reminder-row related-email-row" role="button" tabIndex={0} key={message.uid||i} onClick={()=>{navigateTab("inbox");openInboxMessage(message);}} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();navigateTab("inbox");openInboxMessage(message);}}}><div className="reminder-icon"><Mail size={17}/></div><div className="reminder-copy"><b>{message.subject||"(Konu yok)"}</b><span>{message.date?new Date(message.date).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"}):"Tarih yok"}</span></div><ChevronRight size={15}/></div>):<div className="empty-state"><Mail size={22}/><b>Bu firmadan gelen e-posta bulunamadı</b><span>Gelen kutusunda bu e-posta adresinden gelen bir mesaj olduğunda burada listelenecek.</span></div>}</div><div className="reminder-card"><div className="reminder-icon"><CalendarClock size={18}/></div><div className="reminder-copy"><b>{current.reminder?"Sonraki takip":"Takip planlanmadı"}</b><span>{current.reminder?new Date(current.reminder).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})+" · "+current.reminderType:"Bu firma için hatırlatma ekleyin."}</span></div><button onClick={()=>openEdit(current)}>{current.reminder?"Değiştir":"Hatırlat"}</button></div>
        </>:<div className="empty-state detail-empty"><Search size={30}/><b>{query.trim() ? "Eşleşen firma seçin" : "Firma arayın"}</b><span>{query.trim() ? "Firma detaylarını görüntülemek için arama sonucunu seçin." : "Firma bilgileri yalnızca arama yaptığınızda görüntülenir."}</span></div>}</div></div>
      </section> : activeTab==="reminders" ? <section className="reminders-panel"><div className="panel-head"><div><h2>Hatırlatmalar</h2><span>Geçmiş hatırlatmalar kırmızı, bugünkü hatırlatmalar yeşil gösterilir.</span></div></div><h3 className="reminder-group-title">Aktif hatırlatmalar</h3>{reminderRecords.filter(r=>r.reminder&&!r.reminderCompleted).sort((a,b)=>a.reminder.localeCompare(b.reminder)).map(r=><div className={"reminder-row "+reminderTone(r.reminder)} key={r.id}><label className="reminder-check" title="Tamamlandı olarak işaretle"><input type="checkbox" checked={false} onChange={()=>toggleContactReminder(r,true)}/><span></span></label><div className="reminder-icon"><CalendarClock size={18}/></div><div className="reminder-copy"><b>{r.company||r.email}</b><span>{r.email} · {r.reminderType}</span></div><strong>{new Date(r.reminder).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})}</strong><button className="btn btn-secondary btn-small" onClick={()=>{setDetailReturnTab("reminders");setContactView("all");setSelected(r.id);setQuery("");setStatusFilter("Tümü");setPartnerFilter("Tümü");setVisibleCount(100);navigateTab("contacts");setDetailOpen(true);}}>Kaydı aç</button></div>)}{reminderRecords.filter(r=>r.reminder&&!r.reminderCompleted).length===0&&<div className="empty-state compact"><b>Aktif hatırlatma yok</b><span>Yeni hatırlatmalar firma kartından eklenebilir.</span></div>}<div className="completed-reminders-section"><h3 className="reminder-group-title">Tamamlananlar <span>{reminderRecords.filter(r=>r.reminder&&r.reminderCompleted).length}</span></h3>{reminderRecords.filter(r=>r.reminder&&r.reminderCompleted).sort((a,b)=>String(b.reminderCompletedAt||"").localeCompare(String(a.reminderCompletedAt||""))).map(r=><div className="reminder-row completed" key={r.id}><label className="reminder-check" title="Yeniden aktif hatırlatmalara taşı"><input type="checkbox" checked={true} onChange={()=>toggleContactReminder(r,false)}/><span></span></label><div className="reminder-icon"><CalendarClock size={18}/></div><div className="reminder-copy"><b>{r.company||r.email}</b><span>{r.email} · {r.reminderType}</span></div><strong>{new Date(r.reminder).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})}</strong><span className="reminder-done-label">Tamamlandı</span></div>)}{reminderRecords.filter(r=>r.reminder&&r.reminderCompleted).length===0&&<div className="empty-state compact"><span>Henüz tamamlanan hatırlatma yok.</span></div>}</div></section> : <section className="overview-panel"><div className="overview-grid"><button type="button" className="overview-status" onClick={()=>navigateTab("inbox")}><span className={"status-dot "+statusClass("Toplu mail gönderildi")}></span><span>Bekleyen mailler</span><b>{pendingMailCount}</b></button>{STATUSES.map(status=><button type="button" className="overview-status" key={status} onClick={()=>{const matches=records.filter(r=>r.status===status);if(!matches.length){notify("Bu kategoride açılacak firma bulunamadı.");return;}setDetailReturnTab("overview");setContactView("all");setStatusFilter(status);setPartnerFilter("Tümü");setQuery("");setVisibleCount(100);setSelected(matches[0].id);setDetailReturnTab("overview");window.history.pushState({crmTab:"contacts",detailOpen:false,selected:matches[0].id,returnTab:"overview"},"");setActiveTab("contacts");setDetailOpen(false);}}><span className={"status-dot "+statusClass(status)}></span><span>{status}</span><b>{dashboardSummary ? (dashboardStatuses[status]||0) : records.filter(r=>r.status===status).length}</b></button>)}</div><section className="today-notifications"><div className="section-title"><h3>Bugünün Bildirimleri</h3><span>{todayContactReminders.length} hatırlatma</span></div>{todayContactReminders.map(r=><div className="today-notification" key={"reminder-"+r.id}><div className="reminder-icon"><CalendarClock size={16}/></div><button className="today-notification-copy" onClick={()=>openContactCard(r)}><b>{r.company||r.email}</b><span>{r.reminderType||"Takip"} · {r.email}</span><small>{new Date(r.reminder).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</small></button><button className="btn btn-secondary btn-small" onClick={()=>toggleContactReminder(r,true)}>Tamamlandı</button></div>)}{!todayContactReminders.length&&<div className="empty-state compact"><b>Bugün için bildiriminiz yok</b><span>Hatırlatma saati geldiğinde burada görünecek.</span></div>}</section></section>}
      <footer className="footer"><span>Salesdesk CRM <span>·</span> Satış yönetimi</span><span>v1.0.0</span></footer>
    </main>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setModal(false)}><form className="modal" noValidate onSubmit={saveForm}><div className="modal-head"><div><span className="eyebrow">FİRMA KAYDI</span><h2>{editing?"Firma bilgilerini düzenle":"Yeni firma ekle"}</h2></div><button type="button" className="icon-btn" onClick={()=>setModal(false)}><X size={19}/></button></div><div className="modal-body">{saveFormError&&<div className="mail-test-result error" role="alert"><b>Kayıt hatası</b><div>{saveFormError}</div></div>}<div className="form-grid"><Field label="E-posta adresi *"><input type="email" required value={form.email||""} onChange={e=>{setField("email",e.target.value);if(saveFormError)setSaveFormError("");}} placeholder="ornek@firma.com"/></Field><Field label="Firma adı"><input value={form.company||""} onChange={e=>setField("company",e.target.value)} placeholder="Firma adı"/></Field><Field label="Telefon"><input value={form.phone||""} onChange={e=>setField("phone",e.target.value)} placeholder="+90 5xx xxx xx xx"/></Field><Field label="Yıllık ciro"><input value={form.revenue||""} onChange={e=>setField("revenue",e.target.value)} placeholder="₺ 0"/></Field><Field label="Mevcut ödeme kuruluşu"><input value={form.provider||""} onChange={e=>setField("provider",e.target.value)} placeholder="iyzico, PayTR..."/></Field><Field label="Komisyon oranı (%)"><input value={form.commission||""} onChange={e=>setField("commission",e.target.value)} placeholder="2,89"/></Field><Field label="Web sitesi"><input value={form.website||""} onChange={e=>setField("website",e.target.value)} placeholder="https://"/></Field><Field label="N Kolay Üye İşyeri No"><input value={form.nkolayMemberNo||""} onChange={e=>setField("nkolayMemberNo",e.target.value)} placeholder="Üye işyeri numarası"/></Field><Field label="Hakediş oranı (%)"><input value={form.payoutRate||""} onChange={e=>setField("payoutRate",e.target.value)} placeholder="Örn. 0,50"/></Field><Field label="İş ortağı"><select value={form.partner||""} onChange={e=>setField("partner",e.target.value)}><option value="">İş ortağı seçin</option>{PARTNERS.map(p=><option key={p}>{p}</option>)}</select></Field><Field label="İlk satış statüsü"><select value={form.status||""} onChange={e=>setField("status",e.target.value)}><option value="">Statü seçin (statü seçilirse satış süreci başlar)</option>{STATUSES.map(st=><option key={st} value={st}>{st}</option>)}</select></Field></div><Field label="Görüşme notları"><textarea rows="3" value={form.notes||""} onChange={e=>setField("notes",e.target.value)} placeholder="Firma hakkında notlarınızı yazın..."/></Field><div className="reminder-form"><div className="reminder-form-title"><CalendarClock size={16}/> Hatırlatma</div><div className="form-grid"><Field label="Takip türü"><select value={form.reminderType||"Ara"} onChange={e=>setField("reminderType",e.target.value)}><option>Ara</option><option>Mail at</option><option>PF sor</option></select></Field><Field label="Tarih ve saat"><input type="datetime-local" value={form.reminder||""} onChange={e=>setField("reminder",e.target.value)}/></Field></div></div></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setModal(false)}>Vazgeç</button><button className="btn btn-primary" type="submit" disabled={savingForm}>{savingForm?<Activity size={16} className="spin"/>:<Check size={16}/>}{savingForm?"Kaydediliyor…":editing?"Değişiklikleri kaydet":"Kaydı oluştur"}</button></div></form></div>}

    {deleteConfirmOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setDeleteConfirmOpen(false)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="delete-contact-title"><div className="modal-head"><div><span className="eyebrow">FİRMA KAYDI</span><h2 id="delete-contact-title">Firma kaydını sil</h2></div><button type="button" className="icon-btn" onClick={()=>setDeleteConfirmOpen(false)}><X size={19}/></button></div><div className="modal-body"><p>{current?.email} kaydını silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.</p></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setDeleteConfirmOpen(false)}>Vazgeç</button><button type="button" className="btn btn-primary" onClick={confirmRemove}>Evet, sil</button></div></section></div>}
    {importPreview&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&!importing&&setImportPreview(null)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="import-preview-title"><div className="modal-head"><div><span className="eyebrow">LİSTE KONTROLÜ</span><h2 id="import-preview-title">Yükleme onayı</h2></div><button type="button" className="icon-btn" onClick={()=>setImportPreview(null)} disabled={importing}><X size={19}/></button></div><div className="modal-body"><p><b>{importPreview.file.name}</b> dosyası kontrol edildi. Aşağıdaki kayıtlar CRM ile karşılaştırıldı:</p><div className="mail-server-note"><b>Dosyada bulunan benzersiz e-posta</b><span>{importPreview.total.toLocaleString("tr-TR")} kayıt</span></div><div className="form-grid"><div className="mail-server-note"><b>CRM'de zaten var</b><span>{importPreview.existingInCrm.toLocaleString("tr-TR")} firma</span></div><div className="mail-server-note"><b>Mail gönderilenlerde var</b><span>{importPreview.existingInSentList.toLocaleString("tr-TR")} e-posta</span></div><div className="mail-server-note"><b>Yeni eklenecek</b><span>{(importPreview.newToCrm ?? importPreview.records.length - importPreview.existingInCrm).toLocaleString("tr-TR")} firma</span></div><div className="mail-server-note"><b>Dosya içinde tekrarlı</b><span>{importPreview.repeatedInFile.toLocaleString("tr-TR")} kayıt</span></div><div className="mail-server-note"><b>Geçersiz / okunamayan</b><span>{importPreview.invalid.toLocaleString("tr-TR")} kayıt</span></div></div><p className="mail-privacy-note">CRM’de bulunan firmalar yeniden eklenmez; yalnızca kaynak liste bilgisi güncellenir. Statüler korunur. Yalnızca CRM’de bulunmayan e-posta adresleri yeni firma olarak eklenir.</p></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setImportPreview(null)} disabled={importing}>Vazgeç</button><button type="button" className="btn btn-primary" onClick={confirmImport} disabled={importing||!importPreview.records.length}>{importing?<Activity size={16} className="spin"/>:<Check size={16}/>} {importing?"Yükleniyor…":importPreview.records.length? "Evet, yükle":"Yeni firma yok"}</button></div></section></div>}
    {sentImportLoading&&!sentImportPreview&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true"><div className="modal-head"><div><span className="eyebrow">GÖNDERİLDİ LİSTESİ</span><h2>Dosya hazırlanıyor</h2></div><Activity size={20} className="spin"/></div><div className="modal-body"><p>{sentImportStage||"Dosya işleniyor…"}</p><p className="mail-privacy-note">İşlem tamamlanınca CRM karşılaştırma sonuçları ve yükleme onayı gösterilecek. Henüz hiçbir kayıt eklenmedi.</p></div></section></div>}\n    {sentImportPreview&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&!importing&&setSentImportPreview(null)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="sent-import-preview-title"><div className="modal-head"><div><span className="eyebrow">GÖNDERİLDİ LİSTESİ KONTROLÜ</span><h2 id="sent-import-preview-title">Yükleme onayı</h2></div><button type="button" className="icon-btn" onClick={()=>setSentImportPreview(null)} disabled={importing}><X size={19}/></button></div><div className="modal-body"><p><b>{sentImportPreview.file.name}</b> dosyası CRM ile karşılaştırıldı:</p><div className="mail-server-note"><b>Dosyadaki benzersiz e-posta</b><span>{sentImportPreview.total.toLocaleString("tr-TR")}</span></div><div className="form-grid"><div className="mail-server-note"><b>CRM’de zaten var</b><span>{sentImportPreview.existingInCrm.toLocaleString("tr-TR")}</span></div><div className="mail-server-note"><b>Yeni firma olarak eklenecek</b><span>{sentImportPreview.newToCrm.toLocaleString("tr-TR")}</span></div><div className="mail-server-note"><b>Daha önce gönderildi listesine alınmış</b><span>{sentImportPreview.previouslySent.toLocaleString("tr-TR")}</span></div></div><p className="mail-privacy-note">Onayladığınızda mevcut firmaların statüleri korunur; mail gönderilme tarihleri bu yüklemenin tarihiyle güncellenir. Yalnızca CRM’de bulunmayan adresler yeni firma olarak eklenir.</p></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setSentImportPreview(null)} disabled={importing}>Vazgeç</button><button type="button" className="btn btn-primary" onClick={confirmSentImport} disabled={importing}>{importing?<Activity size={16} className="spin"/>:<Check size={16}/>} {importing?"Yükleniyor…":"Evet, yükle"}</button></div></section></div>}
    {startProcessOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setStartProcessOpen(false)}><form className="modal" onSubmit={e=>{e.preventDefault();beginSalesProcess();}}><div className="modal-head"><div><span className="eyebrow">SATIŞ SÜRECİ</span><h2>CRM sürecini başlat</h2></div><button type="button" className="icon-btn" onClick={()=>setStartProcessOpen(false)}><X size={19}/></button></div><div className="modal-body"><p>{current?.company||current?.email} firması satış sürecine alınacak. Başlangıç statüsü zorunludur.</p><Field label="İlk satış statüsü *"><select required value={startProcessStatus} onChange={e=>setStartProcessStatus(e.target.value)}><option value="">Statü seçin</option>{STATUSES.map(st=><option key={st} value={st}>{st}</option>)}</select></Field></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setStartProcessOpen(false)}>Vazgeç</button><button className="btn btn-primary" type="submit" disabled={!startProcessStatus}><Check size={16}/> Süreci başlat</button></div></form></div>}
    {mailComposeOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&!mailComposeBusy&&setMailComposeOpen(false)}><form className="modal" onSubmit={sendCrmEmail}><div className="modal-head"><div><span className="eyebrow">CRM E-POSTA GÖNDERİMİ</span><h2>Yeni e-posta</h2></div><button type="button" className="icon-btn" onClick={()=>setMailComposeOpen(false)} disabled={mailComposeBusy}><X size={19}/></button></div><div className="modal-body"><Field label="Alıcı e-posta adresi *"><input type="email" required value={mailComposeTo} onChange={e=>setMailComposeTo(e.target.value)} placeholder="ornek@firma.com"/></Field><Field label="Konu *"><input required maxLength={500} value={mailComposeSubject} onChange={e=>setMailComposeSubject(e.target.value)} placeholder="E-posta konusu"/></Field><Field label="Mesaj *"><textarea required rows="9" maxLength={30000} value={mailComposeBody} onChange={e=>setMailComposeBody(e.target.value)} placeholder="Mesajınızı yazın..."/></Field><p className="mail-privacy-note">Başarılı gönderimler E-posta takibi bölümüne kaydedilir.</p></div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={()=>setMailComposeOpen(false)} disabled={mailComposeBusy}>Vazgeç</button><button className="btn btn-primary" type="submit" disabled={mailComposeBusy||!mailComposeTo.trim()||!mailComposeSubject.trim()||!mailComposeBody.trim()}><Mail size={16}/>{mailComposeBusy?"Gönderiliyor…":"Gönder"}</button></div></form></div>}
    {mailTestOpen&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&closeMailTest()}><form className="modal mail-test-modal" onSubmit={testMailConnection}><div className="modal-head"><div><span className="eyebrow">E-POSTA ENTEGRASYONU</span><h2>Gelen kutusunu test et</h2></div><button type="button" className="icon-btn" onClick={closeMailTest}><X size={19}/></button></div><div className="modal-body"><div className="mail-server-note"><b>IMAP sunucusu</b><span>pm.paynkolay.com.tr · 993 · SSL/TLS</span></div><Field label="E-posta adresi"><input type="email" required value={mailTestUser} onChange={e=>setMailTestUser(e.target.value)} autoComplete="username"/></Field><Field label="E-posta parolası"><input type="password" required value={mailTestPassword} onChange={e=>setMailTestPassword(e.target.value)} autoComplete="current-password"/></Field><p className="mail-privacy-note">Parola yalnızca bağlantı testi için kullanılır; kaydedilmez ve test tamamlanınca temizlenir.</p>{mailDiagResult&&<div className={mailDiagResult.ok?"mail-test-result success":"mail-test-result error"}>{mailDiagResult.text}</div>}{mailTestResult&&<div className={mailTestResult.ok?"mail-test-result success":"mail-test-result error"}>{mailTestResult.text}</div>}</div><div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={diagnoseMailServer} disabled={mailDiagBusy}>{mailDiagBusy?"Kontrol ediliyor…":"Sunucu erişimini kontrol et"}</button><button type="button" className="btn btn-secondary" onClick={closeMailTest}>Kapat</button><button className="btn btn-primary" type="submit" disabled={mailTestBusy}><Mail size={16}/>{mailTestBusy?"Bağlantı deneniyor…":"Parolayla test et"}</button></div></form></div>}
    {toast&&<div className="toast"><Check size={16}/>{toast}</div>}
  </div>;
}
function statusClass(s){return s==="Aktif"||s==="Kabul etti"?"success":s==="Teklif iletildi"?"info":s==="Teklif reddedildi"?"danger":s==="Spam"?"muted":"warning";}
function Info({icon:Icon,label,value,link}){return <div className="info-item"><span className="info-icon"><Icon size={16}/></span><div><span>{label}</span>{value?(link?<a href={value.startsWith("http")?value:"https://"+value} target="_blank" rel="noreferrer">{value}<ExternalLink size={12}/></a>:<b>{value}</b>):<b className="empty-value">—</b>}</div></div>}
function Field({label,children}){return <label className="field"><span>{label}</span>{children}</label>}
createRoot(document.getElementById("root")).render(<App/>);