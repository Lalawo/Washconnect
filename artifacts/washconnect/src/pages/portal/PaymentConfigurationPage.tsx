import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle, ArrowRight, Building2, Check, ChevronDown, CircleHelp, CreditCard, LockKeyhole,
  Database, Edit3, Landmark, Plus, RefreshCw, ShieldCheck, WalletCards, X,
} from "lucide-react";
import {
  getGetPartnerPaymentConfigurationQueryKey, getGetPlatformPaymentConfigurationQueryKey,
  getListPartnersQueryKey, useCreatePaymentMethod, useCreatePaymentProvider,
  useGetPartnerPaymentConfiguration, useGetPlatformPaymentConfiguration, useListPartners,
  useSetPartnerPaymentMethod, useUpdatePaymentMethod, useUpdatePaymentProvider,
  type PaymentMethod, type PaymentMethodCategory, type PaymentProvider,
} from "@workspace/api-client-react";

type Tab = "methods" | "providers" | "partners";
type MethodDraft = { methodCode: string; methodName: string; category: PaymentMethodCategory; description: string };
type ProviderDraft = { providerCode: string; providerName: string; providerType: string; environment: "sandbox" | "production" | "both"; endpointUrl: string; credentialSecretRef: string; notes: string; supportedMethodIds: string[] };
const emptyMethod: MethodDraft = { methodCode: "", methodName: "", category: "offline", description: "" };
const emptyProvider: ProviderDraft = { providerCode: "", providerName: "", providerType: "", environment: "sandbox", endpointUrl: "", credentialSecretRef: "", notes: "", supportedMethodIds: [] };

export default function PaymentConfigurationPage() {
  const searchParams = new URLSearchParams(useSearch().replace(/^\?/, ""));
  const requestedTab = searchParams.get("tab");
  const validRequestedTab = requestedTab === "providers" || requestedTab === "partners" || requestedTab === "methods"
    ? requestedTab
    : null;
  const cache = useQueryClient();
  const platform = useGetPlatformPaymentConfiguration();
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const createMethod = useCreatePaymentMethod();
  const updateMethod = useUpdatePaymentMethod();
  const createProvider = useCreatePaymentProvider();
  const updateProvider = useUpdatePaymentProvider();
  const grantMethod = useSetPartnerPaymentMethod();
  const [tab, setTab] = useState<Tab>(validRequestedTab ?? "methods");
  const [partnerId, setPartnerId] = useState("");
  const [methodEdit, setMethodEdit] = useState<PaymentMethod | null>(null);
  const [providerEdit, setProviderEdit] = useState<PaymentProvider | null>(null);
  const [methodFormOpen, setMethodFormOpen] = useState(false);
  const [providerFormOpen, setProviderFormOpen] = useState(false);
  const [methodDraft, setMethodDraft] = useState<MethodDraft>(emptyMethod);
  const [providerDraft, setProviderDraft] = useState<ProviderDraft>(emptyProvider);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState("");
  const selectedPartner = useMemo(() => partners.data?.find((p) => p.id === partnerId), [partners.data, partnerId]);
  const partnerConfig = useGetPartnerPaymentConfiguration(partnerId, {
    query: { enabled: !!partnerId, queryKey: getGetPartnerPaymentConfigurationQueryKey(partnerId) },
  });
  const methods = platform.data?.methods ?? [];
  const providers = platform.data?.providers ?? [];
  const busy = createMethod.isPending || updateMethod.isPending || createProvider.isPending || updateProvider.isPending || grantMethod.isPending;

  const refreshPlatform = () => void cache.invalidateQueries({ queryKey: getGetPlatformPaymentConfigurationQueryKey() });
  const refreshPartner = () => {
    void cache.invalidateQueries({ queryKey: getGetPlatformPaymentConfigurationQueryKey() });
    if (partnerId) void cache.invalidateQueries({ queryKey: getGetPartnerPaymentConfigurationQueryKey(partnerId) });
  };
  const saveMethod = (event: FormEvent) => {
    event.preventDefault(); setFeedback("");
    const data = { ...methodDraft, methodCode: methodDraft.methodCode.trim().toLowerCase().replaceAll("-", "_"), methodName: methodDraft.methodName.trim(), description: methodDraft.description.trim() };
    const done = () => { setMethodEdit(null); setMethodDraft(emptyMethod); setMethodFormOpen(false); setFeedback("Đã lưu phương thức thanh toán."); refreshPlatform(); };
    if (methodEdit) updateMethod.mutate({ id: methodEdit.id, data: { methodName: data.methodName, category: data.category, description: data.description } }, { onSuccess: done, onError: () => setFeedback("Không thể lưu phương thức. Vui lòng thử lại.") });
    else createMethod.mutate({ data }, { onSuccess: done, onError: () => setFeedback("Không thể tạo phương thức. Kiểm tra mã và thử lại.") });
  };
  const saveProvider = (event: FormEvent) => {
    event.preventDefault(); setFeedback("");
    const data = { ...providerDraft, providerCode: providerDraft.providerCode.trim().toLowerCase().replaceAll("-", "_"), providerName: providerDraft.providerName.trim(), providerType: providerDraft.providerType.trim(), endpointUrl: providerDraft.endpointUrl.trim(), credentialSecretRef: providerDraft.credentialSecretRef.trim() || null, notes: providerDraft.notes.trim() };
    const done = () => { setProviderEdit(null); setProviderDraft(emptyProvider); setProviderFormOpen(false); setFeedback("Đã lưu hồ sơ nhà cung cấp."); refreshPlatform(); };
    if (providerEdit) updateProvider.mutate({ id: providerEdit.id, data: { providerName: data.providerName, providerType: data.providerType, environment: data.environment, endpointUrl: data.endpointUrl, credentialSecretRef: data.credentialSecretRef, notes: data.notes, supportedMethodIds: data.supportedMethodIds } }, { onSuccess: done, onError: () => setFeedback("Không thể lưu hồ sơ nhà cung cấp. Vui lòng thử lại.") });
    else createProvider.mutate({ data }, { onSuccess: done, onError: () => setFeedback("Không thể tạo hồ sơ nhà cung cấp. Kiểm tra thông tin và thử lại.") });
  };
  const openMethod = (method?: PaymentMethod) => {
    setMethodEdit(method ?? null);
    setMethodDraft(method ? { methodCode: method.methodCode, methodName: method.methodName, category: method.category, description: method.description } : emptyMethod);
    setMethodFormOpen(true);
  };
  const openProvider = (provider?: PaymentProvider) => {
    setProviderEdit(provider ?? null);
    setProviderDraft(provider ? { providerCode: provider.providerCode, providerName: provider.providerName, providerType: provider.providerType, environment: provider.environment, endpointUrl: provider.endpointUrl, credentialSecretRef: provider.credentialSecretRef ?? "", notes: provider.notes, supportedMethodIds: provider.supportedMethodIds } : emptyProvider);
    setProviderFormOpen(true);
  };
  const grant = (methodId: string, enabled: boolean, providerId: string | null) => {
    if (!partnerId) return;
    setFeedback("");
    grantMethod.mutate({ partnerId, methodId, data: { enabled, providerId } }, {
      onSuccess: () => { setFeedback("Đã cập nhật phạm vi phương thức cho đối tác."); refreshPartner(); },
      onError: () => setFeedback("Không thể cập nhật quyền. Vui lòng thử lại."),
    });
  };
  const filteredMethods = methods.filter((m) => `${m.methodName} ${m.methodCode} ${m.category}`.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    if (validRequestedTab) setTab(validRequestedTab);
  }, [validRequestedTab]);

  return <div className="wc-module wc-superadmin wc-payment-admin">
    <header className="wc-pay-hero">
      <div className="wc-pay-hero-copy"><span className="wc-pay-eyebrow"><span /> QUẢN TRỊ NỀN TẢNG <span className="wc-eyebrow-rule" /> THIẾT LẬP THANH TOÁN</span><h1>Phương thức thanh toán<span>.</span></h1><p>Quản lý danh mục, hồ sơ nhà cung cấp và quyền sử dụng của từng đối tác.</p></div>
      <div className="wc-pay-hero-stamp"><CreditCard size={20} /><span>PAYMENT<br />CONTROL</span><b>01</b></div>
      <div className="wc-pay-scope"><ShieldCheck size={15} /><span><b>Phạm vi Super Admin</b><small>Cấu hình nền tảng · không phải giao dịch</small></span></div>
    </header>

    <div className="wc-pay-summary">
      <div><span className="wc-summary-icon"><CreditCard size={16} /></span><span><small>PHƯƠNG THỨC</small><b>{platform.isLoading ? "—" : methods.length}</b></span><em>Danh mục nền tảng</em></div>
      <div><span className="wc-summary-icon provider"><Landmark size={16} /></span><span><small>NHÀ CUNG CẤP</small><b>{platform.isLoading ? "—" : providers.length}</b></span><em>Hồ sơ cấu hình</em></div>
      <div><span className="wc-summary-icon partner"><Building2 size={16} /></span><span><small>ĐỐI TÁC</small><b>{partners.isLoading ? "—" : partners.data?.length ?? 0}</b></span><em>Phạm vi cấp quyền</em></div>
      <div className="wc-summary-note"><span className="wc-mini-lines" /><span><b>Thiết lập, không xử lý</b><small>Không có luồng thanh toán thực tế trên màn hình này.</small></span></div>
    </div>

    <div className="wc-pay-workspace">
      <nav className="wc-pay-tabs" role="tablist" aria-label="Khu vực cấu hình">
        {([{ id: "methods", label: "Phương thức", icon: CreditCard }, { id: "providers", label: "Nhà cung cấp", icon: Landmark }, { id: "partners", label: "Cấp cho đối tác", icon: Building2 }] as const).map(({ id, label, icon: Icon }, index) =>
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setFeedback(""); }} data-testid={`tab-payment-${id}`}><span className="wc-tab-index">0{index + 1}</span><Icon size={16} /><span>{label}</span><ArrowRight size={13} className="wc-tab-arrow" /></button>)}
      </nav>
      <section className="wc-pay-content">
        {platform.isLoading && <div className="wc-admin-skeleton" aria-label="Đang tải cấu hình"><i /><i /><i /><i /></div>}
        {platform.isError && <div className="wc-admin-state error"><AlertCircle size={21} /><b>Không tải được cấu hình thanh toán</b><span>Hãy kiểm tra kết nối và thử tải lại.</span><button type="button" onClick={() => void platform.refetch()} data-testid="button-retry-platform-payments"><RefreshCw size={14} /> Tải lại</button></div>}
        {!platform.isLoading && !platform.isError && <>
          {tab === "methods" && <section role="tabpanel">
            <div className="wc-content-title"><div><p className="wc-section-kicker">01 / DANH MỤC NỀN TẢNG</p><h2>Phương thức thanh toán</h2><p>Mã phương thức được dùng chung xuyên suốt mạng lưới.</p></div><button className="wc-primary-btn" type="button" onClick={() => openMethod()} data-testid="button-add-payment-method"><Plus size={15} /> Thêm phương thức</button></div>
            <div className="wc-filter-row"><label className="wc-search"><span>Tìm trong danh mục</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên hoặc mã phương thức…" data-testid="input-search-payment-method" /></label><span className="wc-result-count">{filteredMethods.length} kết quả</span></div>
            {methods.length === 0 ? <EmptyState title="Chưa có phương thức" detail="Tạo phương thức nền tảng đầu tiên để bắt đầu thiết lập phạm vi." action="Tạo phương thức" onAction={() => openMethod()} /> : filteredMethods.length === 0 ? <EmptyState title="Không tìm thấy kết quả" detail="Thử từ khóa khác để tìm trong danh mục." /> : <div className="wc-table-wrap"><table className="wc-pay-table"><thead><tr><th>PHƯƠNG THỨC</th><th>NHÓM</th><th>MÔ TẢ</th><th>TRẠNG THÁI</th><th></th></tr></thead><tbody>{filteredMethods.map((method) => <tr key={method.id} data-testid={`row-payment-method-${method.id}`}><td><span className="wc-table-method-icon"><CreditCard size={15} /></span><span className="wc-table-primary">{method.methodName}<code>{method.methodCode}</code></span></td><td><CategoryTag value={method.category} /></td><td className="wc-cell-description">{method.description || "—"}</td><td><StatusTag status={method.status} /></td><td className="text-right"><button className="wc-icon-btn" type="button" title="Chỉnh sửa phương thức" onClick={() => openMethod(method)} data-testid={`button-edit-method-${method.id}`}><Edit3 size={14} /></button><button className={`wc-icon-btn ${method.status === "active" ? "wc-icon-warn" : ""}`} type="button" title={method.status === "active" ? "Tạm ngưng" : "Kích hoạt"} onClick={() => updateMethod.mutate({ id: method.id, data: { status: method.status === "active" ? "suspended" : "active" } }, { onSuccess: refreshPlatform, onError: () => setFeedback("Không thể đổi trạng thái phương thức.") })} data-testid={`button-toggle-method-${method.id}`}>{method.status === "active" ? <X size={14} /> : <Check size={14} />}</button></td></tr>)}</tbody></table></div>}
          </section>}
          {tab === "providers" && <section role="tabpanel">
            <div className="wc-content-title"><div><p className="wc-section-kicker">02 / HỒ SƠ TÍCH HỢP</p><h2>Nhà cung cấp</h2><p>Chỉ lưu thông tin mô tả và tham chiếu cấu hình, không nhập thông tin xác thực.</p></div><button className="wc-primary-btn" type="button" onClick={() => openProvider()} data-testid="button-add-payment-provider"><Plus size={15} /> Thêm hồ sơ</button></div>
            {providers.length === 0 ? <EmptyState title="Chưa có nhà cung cấp" detail="Thêm hồ sơ nhà cung cấp để dùng trong cấu hình phương thức." action="Thêm hồ sơ" onAction={() => openProvider()} /> : <div className="wc-provider-list">{providers.map((provider) => <article className="wc-provider-card" key={provider.id} data-testid={`card-payment-provider-${provider.id}`}><div className="wc-provider-symbol"><Landmark size={18} /></div><div className="wc-provider-info"><div className="wc-provider-name">{provider.providerName}<code>{provider.providerCode}</code><StatusTag status={provider.status} /></div><p>{provider.providerType} <span>·</span> {environmentLabel(provider.environment)}</p><div className="wc-provider-meta"><span><Database size={12} /> {provider.supportedMethodIds.length} phương thức hỗ trợ</span><span className={`wc-connection-badge ${provider.connectionStatus}`}><i />{connectionLabel(provider.connectionStatus)}</span></div>{provider.credentialSecretRef && <p className="wc-secret-ref">Tham chiếu lưu trữ: <code>{provider.credentialSecretRef}</code></p>}</div><button className="wc-secondary-btn" type="button" onClick={() => openProvider(provider)} data-testid={`button-edit-provider-${provider.id}`}><Edit3 size={14} /> Chỉnh sửa</button><button className="wc-icon-btn" type="button" aria-label={provider.status === "active" ? "Tạm ngưng hồ sơ" : "Kích hoạt hồ sơ"} onClick={() => updateProvider.mutate({ id: provider.id, data: { status: provider.status === "active" ? "suspended" : "active" } }, { onSuccess: refreshPlatform, onError: () => setFeedback("Không thể đổi trạng thái hồ sơ.") })} data-testid={`button-toggle-provider-${provider.id}`}>{provider.status === "active" ? <X size={14} /> : <Check size={14} />}</button></article>)}</div>}
            <aside className="wc-connection-note"><CircleHelp size={16} /><div><b>Trạng thái kết nối chỉ mang tính cấu hình</b><span>“Chưa cấu hình”, “Chưa xác minh” và “Tạm ngưng” không đại diện cho kết quả kiểm tra kết nối.</span></div></aside>
          </section>}
          {tab === "partners" && <section role="tabpanel">
            <div className="wc-content-title"><div><p className="wc-section-kicker">03 / PHÂN QUYỀN PHƯƠNG THỨC</p><h2>Cấp phương thức cho đối tác</h2><p>Đối tác chỉ có thể bật các phương thức được cấp tại địa điểm của họ.</p></div><span className="wc-admin-scope-tag"><ShieldCheck size={13} /> Toàn mạng lưới</span></div>
            {partners.isLoading ? <div className="wc-admin-skeleton"><i /><i /></div> : partners.isError ? <div className="wc-admin-state error"><AlertCircle size={20} /><b>Không tải được danh sách đối tác</b><button type="button" onClick={() => void partners.refetch()} data-testid="button-retry-partners"><RefreshCw size={14} /> Thử lại</button></div> : (partners.data?.length ?? 0) === 0 ? <EmptyState title="Chưa có đối tác" detail="Danh sách đối tác sẽ xuất hiện tại đây khi đã được đăng ký." /> : <>
              <label className="wc-partner-select"><span>ĐỐI TÁC ĐƯỢC QUẢN LÝ</span><span className="wc-select-wrap"><Building2 size={15} /><select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} data-testid="select-payment-partner"><option value="">Chọn đối tác…</option>{partners.data?.map((partner) => <option value={partner.id} key={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select><ChevronDown size={15} /></span></label>
              {partnerId && <div className="wc-grant-area">{partnerConfig.isLoading ? <div className="wc-admin-skeleton"><i /><i /><i /></div> : partnerConfig.isError ? <div className="wc-admin-state error"><AlertCircle size={20} /><b>Không tải được cấu hình của đối tác</b><button type="button" onClick={() => void partnerConfig.refetch()} data-testid="button-retry-partner-payment"><RefreshCw size={14} /> Thử lại</button></div> : partnerConfig.data && <><div className="wc-grant-header"><div><p className="wc-section-kicker">ĐANG CẤU HÌNH</p><h3>{partnerConfig.data.partnerName}</h3></div><span>{partnerConfig.data.methods.filter((m) => m.enabled).length} phương thức đã cấp</span></div>{partnerConfig.data.methods.length === 0 ? <EmptyState title="Chưa có phương thức nền tảng" detail="Tạo phương thức trước khi cấp cho đối tác." /> : <div className="wc-grant-list">{partnerConfig.data.methods.map((method) => {
                const candidates = method.providers;
                return <article className="wc-grant-row" key={method.methodId} data-testid={`row-partner-method-${method.methodId}`}><span className="wc-table-method-icon"><CreditCard size={15} /></span><div className="wc-grant-method"><b>{method.methodName}</b><small><code>{method.methodCode}</code> · {categoryLabel(method.category)}</small></div><label className="wc-grant-provider"><span>NHÀ CUNG CẤP</span><select value={method.providerId ?? ""} disabled={busy} onChange={(e) => grant(method.methodId, method.enabled, e.target.value || null)} data-testid={`select-provider-grant-${method.methodId}`}><option value="">Không gán</option>{candidates.map((p) => <option key={p.id} value={p.id} disabled={p.status !== "active"}>{p.providerName} · {environmentLabel(p.environment)}{p.status !== "active" ? " · Tạm ngưng" : ""}</option>)}</select></label><label className="wc-grant-toggle"><span>{method.enabled ? "Đã cấp" : "Chưa cấp"}</span><span className="wc-toggle"><input type="checkbox" checked={method.enabled} disabled={busy || method.status !== "active" && !method.enabled} onChange={(e) => grant(method.methodId, e.target.checked, method.providerId)} aria-label={`${method.enabled ? "Thu hồi" : "Cấp"} ${method.methodName}`} data-testid={`toggle-partner-method-${method.methodId}`} /><i /></span></label></article>;
              })}</div>}</>}</div>}
            </>}
          </section>}
        </>}
      </section>
    </div>
    {feedback && <div className={`wc-admin-feedback ${feedback.startsWith("Không") ? "is-error" : ""}`} role="status"><Check size={15} />{feedback}<button type="button" onClick={() => setFeedback("")} aria-label="Đóng thông báo"><X size={14} /></button></div>}
    {methodFormOpen && tab === "methods" && <EditorPanel title={methodEdit ? "Chỉnh sửa phương thức" : "Phương thức mới"} onClose={() => { setMethodEdit(null); setMethodDraft(emptyMethod); setMethodFormOpen(false); }} onSubmit={saveMethod} busy={busy} submitLabel={methodEdit ? "Lưu thay đổi" : "Tạo phương thức"} testId="form-payment-method">
            <div className="wc-form-grid"><Field label="Mã phương thức" value={methodDraft.methodCode} disabled={!!methodEdit} onChange={(v) => setMethodDraft({ ...methodDraft, methodCode: v })} placeholder="vd: bank_qr" required hint="Chữ thường, số và dấu gạch dưới." /><Field label="Tên hiển thị" value={methodDraft.methodName} onChange={(v) => setMethodDraft({ ...methodDraft, methodName: v })} placeholder="Tên phương thức" required /><label className="wc-form-field"><span>Nhóm phương thức</span><select data-testid="select-method-category" value={methodDraft.category} onChange={(e) => setMethodDraft({ ...methodDraft, category: e.target.value as PaymentMethodCategory })}><option value="offline">Tại quầy</option><option value="bank">Ngân hàng</option><option value="card">Thẻ</option><option value="wallet">Ví điện tử</option><option value="package">Gói dịch vụ</option><option value="corporate">Doanh nghiệp</option></select></label><label className="wc-form-field wc-span-2"><span>Mô tả <small>Không bắt buộc</small></span><textarea data-testid="input-method-description" value={methodDraft.description} maxLength={500} onChange={(e) => setMethodDraft({ ...methodDraft, description: e.target.value })} placeholder="Ghi chú ngắn cho đội vận hành" /></label></div>
    </EditorPanel>}
    {providerFormOpen && tab === "providers" && <EditorPanel title={providerEdit ? "Chỉnh sửa hồ sơ" : "Hồ sơ nhà cung cấp"} onClose={() => { setProviderEdit(null); setProviderDraft(emptyProvider); setProviderFormOpen(false); }} onSubmit={saveProvider} busy={busy} submitLabel={providerEdit ? "Lưu thay đổi" : "Tạo hồ sơ"} testId="form-payment-provider">
      <div className="wc-form-grid"><Field label="Mã hồ sơ" value={providerDraft.providerCode} disabled={!!providerEdit} onChange={(v) => setProviderDraft({ ...providerDraft, providerCode: v })} placeholder="vd: partner_bank" required /><Field label="Tên nhà cung cấp" value={providerDraft.providerName} onChange={(v) => setProviderDraft({ ...providerDraft, providerName: v })} placeholder="Tên hiển thị" required /><Field label="Loại nhà cung cấp" value={providerDraft.providerType} onChange={(v) => setProviderDraft({ ...providerDraft, providerType: v })} placeholder="Ngân hàng, ví điện tử…" required /><label className="wc-form-field"><span>Môi trường</span><select data-testid="select-provider-environment" value={providerDraft.environment} onChange={(e) => setProviderDraft({ ...providerDraft, environment: e.target.value as ProviderDraft["environment"] })}><option value="sandbox">Thử nghiệm</option><option value="production">Vận hành</option><option value="both">Cả hai</option></select></label><Field label="Địa chỉ endpoint" value={providerDraft.endpointUrl} onChange={(v) => setProviderDraft({ ...providerDraft, endpointUrl: v })} placeholder="URL tham chiếu (không bắt buộc)" /><Field label="Tên tham chiếu bí mật" value={providerDraft.credentialSecretRef} onChange={(v) => setProviderDraft({ ...providerDraft, credentialSecretRef: v.toUpperCase() })} placeholder="VD: BANK_API_KEY_REF" hint="Chỉ tên tham chiếu; không nhập giá trị bí mật." /><label className="wc-form-field wc-span-2"><span>Phương thức hỗ trợ</span><div className="wc-method-checks">{methods.map((method) => <label key={method.id}><input type="checkbox" data-testid={`checkbox-provider-method-${method.id}`} checked={providerDraft.supportedMethodIds.includes(method.id)} onChange={(e) => setProviderDraft({ ...providerDraft, supportedMethodIds: e.target.checked ? [...providerDraft.supportedMethodIds, method.id] : providerDraft.supportedMethodIds.filter((id) => id !== method.id) })} /><span>{method.methodName}</span></label>)}</div></label><label className="wc-form-field wc-span-2"><span>Ghi chú <small>Không bắt buộc</small></span><textarea data-testid="input-provider-notes" value={providerDraft.notes} maxLength={1000} onChange={(e) => setProviderDraft({ ...providerDraft, notes: e.target.value })} placeholder="Thông tin mô tả nội bộ" /></label></div>
    </EditorPanel>}
    <p className="wc-pay-footnote"><LockKeyhole size={12} /> Cấu hình này chỉ mô tả danh mục và phạm vi; không bao gồm checkout, xử lý cổng, webhook hay nhập giá trị bí mật.</p>
  </div>;
}

function EmptyState({ title, detail, action, onAction }: { title: string; detail: string; action?: string; onAction?: () => void }) {
  return <div className="wc-pay-empty"><span><WalletCards size={20} /></span><b>{title}</b><p>{detail}</p>{action && onAction && <button type="button" onClick={onAction}><Plus size={14} />{action}</button>}</div>;
}
function CategoryTag({ value }: { value: string }) { return <span className="wc-category-tag">{categoryLabel(value)}</span>; }
function StatusTag({ status }: { status: string }) { return <span className={`wc-status-tag ${status === "active" ? "active" : "suspended"}`}><i />{status === "active" ? "Đang hoạt động" : "Tạm ngưng"}</span>; }
function EditorPanel({ title, onClose, onSubmit, busy, submitLabel, testId, children }: { title: string; onClose: () => void; onSubmit: (e: FormEvent) => void; busy: boolean; submitLabel: string; testId: string; children: ReactNode }) {
  return <div className="wc-editor-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><form className="wc-editor-panel" onSubmit={onSubmit} data-testid={testId}><header><div><span className="wc-section-kicker">CẤU HÌNH NỀN TẢNG</span><h2>{title}</h2></div><button type="button" onClick={onClose} aria-label="Đóng biểu mẫu"><X size={17} /></button></header>{children}<footer><button type="button" className="wc-secondary-btn" onClick={onClose}>Hủy</button><button type="submit" className="wc-primary-btn" disabled={busy}>{busy ? "Đang lưu…" : submitLabel}<ArrowRight size={14} /></button></footer></form></div>;
}
function Field({ label, value, onChange, placeholder, required, disabled, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; required?: boolean; disabled?: boolean; hint?: string }) {
  const id = `input-${label.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  return <label className="wc-form-field"><span>{label}{required && <em> *</em>}</span><input data-testid={id} required={required} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />{hint && <small>{hint}</small>}</label>;
}
function categoryLabel(value: string) { return ({ offline: "Tại quầy", bank: "Ngân hàng", card: "Thẻ", wallet: "Ví điện tử", package: "Gói dịch vụ", corporate: "Doanh nghiệp" } as Record<string, string>)[value] ?? value; }
function environmentLabel(value: string) { return ({ sandbox: "Thử nghiệm", production: "Vận hành", both: "Cả hai môi trường" } as Record<string, string>)[value] ?? value; }
function connectionLabel(value: string) { return ({ not_configured: "Chưa cấu hình", unverified: "Chưa xác minh", suspended: "Tạm ngưng" } as Record<string, string>)[value] ?? "Chưa cấu hình"; }
