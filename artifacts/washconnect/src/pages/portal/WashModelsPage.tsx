import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useParams } from "wouter";
import {
  Activity, ArrowLeft, ChevronRight, CircleDollarSign,
  Clock3, Filter, Layers3, MapPin, Plus, Search, ShieldCheck, Sparkles,
  UsersRound, WashingMachine, X,
} from "lucide-react";

type Model = {
  id: string; code: string; name: string; category: string; status: "Active" | "Draft" | "Review";
  summary: string; vehicles: string[]; modes: string[]; duration: number; sites: number;
  services: string[]; steps: { name: string; duration: number; owner: string }[];
  staff: string; equipment: string; space: string; price: string; volume: string; rating: string;
};

const seed: Model[] = [
  { id: "manual-wash", code: "MW", name: "Manual Wash", category: "Core wash", status: "Active", summary: "A careful hand wash with a repeatable, quality-checked finish.", vehicles: ["Car", "SUV", "Van"], modes: ["Manual"], duration: 32, sites: 86, services: ["Exterior hand wash", "Wheel & tire clean", "Interior vacuum"], steps: [{ name: "Vehicle intake & condition check", duration: 4, owner: "Service advisor" }, { name: "Pre-rinse & foam", duration: 6, owner: "Wash technician" }, { name: "Two-bucket hand wash", duration: 12, owner: "Wash technician" }, { name: "Dry, wheels & quality check", duration: 10, owner: "Finishing crew" }], staff: "2 technicians", equipment: "Foam cannon, pressure washer, microfiber kit", space: "1 manual bay", price: "120,000–190,000 ₫", volume: "18.4k", rating: "4.8" },
  { id: "automatic-wash", code: "AW", name: "Automatic Wash", category: "Core wash", status: "Active", summary: "A consistent express wash for high-throughput tunnel and in-bay sites.", vehicles: ["Car", "SUV"], modes: ["Automatic"], duration: 12, sites: 64, services: ["Express exterior", "Undercarriage rinse", "Air dry"], steps: [{ name: "Queue & vehicle alignment", duration: 2, owner: "Attendant" }, { name: "Pre-soak & wash cycle", duration: 6, owner: "Equipment" }, { name: "Dry & release check", duration: 4, owner: "Attendant" }], staff: "1 attendant", equipment: "In-bay automatic system", space: "1 automatic bay", price: "60,000–110,000 ₫", volume: "26.1k", rating: "4.6" },
  { id: "self-service-wash", code: "SSW", name: "Self-Service Wash", category: "Self-service", status: "Active", summary: "Customer-operated wash stations with timed tools and clear instructions.", vehicles: ["Car", "SUV", "Motorcycle"], modes: ["Self-service"], duration: 20, sites: 39, services: ["Wash bay access", "Foam brush", "Rinse & wax options"], steps: [{ name: "Select wash program", duration: 2, owner: "Customer" }, { name: "Foam, wash & rinse", duration: 14, owner: "Customer" }, { name: "Bay reset", duration: 4, owner: "Site attendant" }], staff: "Customer + 1 attendant", equipment: "Metered wash wand, foam brush", space: "1 self-service bay", price: "40,000–80,000 ₫", volume: "9.8k", rating: "4.4" },
  { id: "mobile-wash", code: "MB", name: "Mobile Wash", category: "Convenience", status: "Review", summary: "A water-conscious on-location service for eligible parked vehicles.", vehicles: ["Car", "SUV", "Van"], modes: ["Mobile"], duration: 45, sites: 18, services: ["Rinseless exterior", "Glass clean", "Cabin refresh"], steps: [{ name: "Confirm access & vehicle", duration: 5, owner: "Mobile team" }, { name: "Rinseless exterior clean", duration: 24, owner: "Mobile technician" }, { name: "Cabin touch-up & handoff", duration: 16, owner: "Mobile technician" }], staff: "2 mobile technicians", equipment: "Mobile kit, waterless wash system", space: "Assigned parking zone", price: "180,000–350,000 ₫", volume: "2.7k", rating: "4.7" },
  { id: "detailing-wash", code: "DW", name: "Detailing Wash", category: "Detailing", status: "Active", summary: "A deeper clean with interior care and a documented finish inspection.", vehicles: ["Car", "SUV", "Van"], modes: ["Manual"], duration: 105, sites: 42, services: ["Exterior detail wash", "Interior deep clean", "Sealant finish"], steps: [{ name: "Walkaround & scope", duration: 10, owner: "Detail lead" }, { name: "Exterior decontamination", duration: 30, owner: "Detail technician" }, { name: "Interior deep clean", duration: 45, owner: "Detail technician" }, { name: "Finish inspection & handoff", duration: 20, owner: "Detail lead" }], staff: "2 detail technicians", equipment: "Extractor, polishers, detailing kit", space: "1 detailing bay", price: "1,200,000–2,400,000 ₫", volume: "4.2k", rating: "4.9" },
  { id: "premium-wash", code: "PW", name: "Premium Wash", category: "Premium care", status: "Active", summary: "A high-touch exterior and cabin package with priority quality review.", vehicles: ["Car", "SUV"], modes: ["Manual"], duration: 58, sites: 31, services: ["Premium hand wash", "Interior refresh", "Paint protectant"], steps: [{ name: "Welcome & select finish", duration: 5, owner: "Service advisor" }, { name: "Premium exterior wash", duration: 22, owner: "Wash team" }, { name: "Cabin refresh", duration: 18, owner: "Interior specialist" }, { name: "Protection & final review", duration: 13, owner: "Quality lead" }], staff: "3-person team", equipment: "Foam system, interior kit, sealant", space: "1 premium bay", price: "280,000–460,000 ₫", volume: "6.3k", rating: "4.9" },
  { id: "motorcycle-wash", code: "MC", name: "Motorcycle Wash", category: "Specialty", status: "Active", summary: "A low-pressure, component-aware wash designed for motorcycles.", vehicles: ["Motorcycle"], modes: ["Manual"], duration: 24, sites: 22, services: ["Gentle body wash", "Wheel clean", "Dry & protect"], steps: [{ name: "Safety check & cool-down", duration: 4, owner: "Motorcycle specialist" }, { name: "Low-pressure wash", duration: 10, owner: "Motorcycle specialist" }, { name: "Dry, protect & inspect", duration: 10, owner: "Motorcycle specialist" }], staff: "1 motorcycle specialist", equipment: "Low-pressure lance, detailing brushes", space: "Motorcycle wash pad", price: "50,000–90,000 ₫", volume: "3.1k", rating: "4.8" },
  { id: "hybrid-wash", code: "HY", name: "Hybrid Wash", category: "Core wash", status: "Draft", summary: "An assisted wash blending automated throughput with a hand-finished touch.", vehicles: ["Car", "SUV", "Van"], modes: ["Automatic", "Manual"], duration: 26, sites: 7, services: ["Automatic base cycle", "Hand-finished wheels", "Towel dry"], steps: [{ name: "Intake & position", duration: 3, owner: "Attendant" }, { name: "Automatic wash cycle", duration: 12, owner: "Equipment" }, { name: "Hand finish & release", duration: 11, owner: "Finishing crew" }], staff: "2 attendants", equipment: "In-bay automatic + hand-finish kit", space: "Automatic bay + finish zone", price: "160,000–250,000 ₫", volume: "1.2k", rating: "4.7" },
];

let localModels = seed;
const tabs = ["Overview", "Services", "Workflow", "Requirements", "Pricing Reference", "Assigned Sites", "Performance", "History"] as const;
type Tab = typeof tabs[number];
const sites = [
  ["WC-014", "WashConnect Thảo Điền", "Ho Chi Minh City", "An Phúc Mobility"],
  ["WC-021", "WashConnect Ninh Kiều", "Cần Thơ", "Mekong Auto Care"],
  ["WC-032", "WashConnect Hải Châu", "Đà Nẵng", "Bờ Biển Service"],
  ["WC-046", "WashConnect Cầu Giấy", "Hà Nội", "Thành Đô Car Care"],
  ["WC-058", "WashConnect Đà Lạt", "Lâm Đồng", "Cao Nguyên Wash"],
  ["WC-063", "WashConnect Tân Bình", "Ho Chi Minh City", "An Phúc Mobility"],
] as const;

const fieldClass = "h-10 w-full rounded-lg border border-[#d7e3de] bg-white px-3 text-sm text-[#294447] outline-none focus:border-[#6ea99a]";
function SampleBanner() {
  return <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#ddcfaa] bg-[#fbf5e7] px-4 py-3 text-[#6c5b34]" role="status" data-testid="wash-models-sample-banner">
    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-[#c6ad6b] font-mono text-[10px] font-bold">i</span>
    <div><p className="text-xs font-bold">LOCAL SAMPLE PREVIEW · fictional data only</p><p className="mt-1 text-[11px] leading-5 text-[#85734e]">Nothing here is connected to WashConnect records. Search, selection and model creation stay in this browser session and do not publish or save changes.</p></div>
  </div>;
}
function PageHead({ eyebrow, title, description, right }: { eyebrow: string; title: string; description: string; right?: ReactNode }) {
  return <header className="mb-5 flex flex-col justify-between gap-4 rounded-2xl border border-[#ccddd4] bg-[#e9f2ed] p-5 sm:flex-row sm:items-end sm:px-7 sm:py-6">
    <div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#4a8177]">{eyebrow} / local sample</p><h1 className="mt-2 text-[clamp(1.8rem,4vw,2.55rem)] font-semibold leading-tight tracking-[-.05em] text-[#20383a]" data-testid="wash-models-page-title">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[#687d77]">{description}</p></div>{right}
  </header>;
}
function Pill({ children, tone = "mint" }: { children: ReactNode; tone?: "mint" | "gold" | "gray" }) {
  const colors = { mint: "bg-[#e6f2eb] text-[#497565]", gold: "bg-[#f7f0df] text-[#876f36]", gray: "bg-[#eff2f0] text-[#6d7c77]" };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold ${colors[tone]}`}>{children}</span>;
}
function LocalNavigation() {
  const links = [["Catalog", "/wash-models"], ["Categories", "/wash-model-categories"], ["Service mapping", "/wash-model-service-mapping"], ["Workflow", "/wash-model-workflow"], ["Requirements", "/wash-model-requirements"], ["Site assignment", "/wash-model-site-assignment"]];
  return <nav className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-[#dce7e1] bg-white p-1.5" aria-label="Wash model configuration" data-testid="wash-models-config-nav">
    {links.map(([label, href]) => <Link key={href} href={href} className="shrink-0 rounded-lg px-3 py-2 text-[11px] font-semibold text-[#687e77] transition hover:bg-[#eef5f0] hover:text-[#28695f]" data-testid={`link-wash-model-nav-${href.slice(1)}`}>{label}</Link>)}
  </nav>;
}
function AppFrame({ children }: { children: ReactNode }) {
  return <div className="wc-module min-w-0"><SampleBanner /><LocalNavigation />{children}</div>;
}

export function WashModelsCatalogPage() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [category, setCategory] = useState("All categories");
  const [showCreate, setShowCreate] = useState(false);
  const [version, setVersion] = useState(0);
  const filtered = useMemo(() => localModels.filter((model) =>
    `${model.name} ${model.code} ${model.category}`.toLowerCase().includes(search.toLowerCase()) &&
    (status === "All statuses" || model.status === status) &&
    (category === "All categories" || model.category === category),
  ), [search, status, category, version]);
  const activeCount = localModels.filter((model) => model.status === "Active").length;
  return <AppFrame>
    <PageHead eyebrow="Configuration / Wash models" title="Wash Models" description="The central catalog of reusable service models. Define the rules once; sites configure their own hours, bays and assignments in Location Setup." right={<button type="button" onClick={() => setShowCreate(true)} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#176c70] px-4 text-xs font-bold text-white transition hover:bg-[#105b60]" data-testid="button-create-wash-model"><Plus size={15} />Create Wash Model</button>} />
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      {[["Catalog models", String(localModels.length).padStart(2, "0"), "Reusable network definitions"], ["Active models", String(activeCount).padStart(2, "0"), "Available in central catalog"], ["Site links", "317", "Fictional assignments across sample sites"]].map(([label, value, note], i) => <div key={label} className={`rounded-xl border p-4 ${i === 0 ? "border-[#c9ddd2] bg-[#e8f2eb]" : "border-[#dce7e1] bg-white"}`} data-testid={`wash-model-metric-${i}`}><p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#72857d]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p><p className="mt-1 text-[10px] text-[#899791]">{note}</p></div>)}
    </div>
    <section className="overflow-hidden rounded-xl border border-[#dce7e1] bg-white">
      <div className="flex flex-col gap-3 border-b border-[#e7eeea] bg-[#f9fbf9] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-sm font-semibold text-[#30494a]">Central catalog</h2><p className="mt-1 text-[10px] text-[#87958f]">Select a model to inspect its full 360 profile.</p></div>
        <div className="grid gap-2 sm:grid-cols-[minmax(180px,260px)_150px_160px]">
          <label className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#84968e]" /><input value={search} onChange={(e) => setSearch(e.target.value)} className={`${fieldClass} pl-9`} placeholder="Search models or codes" aria-label="Search wash models" data-testid="input-wash-model-search" /></label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={fieldClass} aria-label="Filter by status" data-testid="select-wash-model-status"><option>All statuses</option><option>Active</option><option>Draft</option><option>Review</option></select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={fieldClass} aria-label="Filter by category" data-testid="select-wash-model-category"><option>All categories</option>{Array.from(new Set(localModels.map((m) => m.category))).map((item) => <option key={item}>{item}</option>)}</select>
        </div>
      </div>
      <div className="flex items-center justify-between px-4 py-3 text-[10px] text-[#87958f]"><span className="inline-flex items-center gap-1.5"><Filter size={13} /> Showing {filtered.length} of {localModels.length} models</span><span>Central rules · sample only</span></div>
      {filtered.length ? <div className="divide-y divide-[#edf1ee]">
        {filtered.map((model, index) => <button type="button" key={model.id} onClick={() => setLocation(`/wash-models/${model.id}`)} className="grid w-full gap-3 px-4 py-4 text-left transition hover:bg-[#f7faf8] sm:grid-cols-[minmax(210px,1.35fr)_1fr_1fr_110px_90px_24px] sm:items-center sm:px-5" data-testid={`row-wash-model-${model.code}`}>
          <span className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#d8e7de] bg-[#edf5ef] font-mono text-xs font-bold text-[#47796b]">{model.code}</span><span className="min-w-0"><span className="block truncate text-sm font-semibold text-[#30494a]">{model.name}</span><span className="mt-1 block truncate text-[10px] text-[#899791]">{model.summary}</span></span></span>
          <span className="sm:border-l sm:border-[#edf1ee] sm:pl-4"><span className="block text-[9px] font-bold uppercase tracking-[.1em] text-[#91a098]">Category</span><span className="mt-1 block text-xs text-[#586e67]">{model.category}</span></span>
          <span><span className="block text-[9px] font-bold uppercase tracking-[.1em] text-[#91a098]">Vehicle / mode</span><span className="mt-1 block truncate text-xs text-[#586e67]">{model.vehicles.join(", ")} · {model.modes.join(", ")}</span></span>
          <span className="flex items-center gap-2 sm:block"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${model.status === "Active" ? "bg-[#e6f2eb] text-[#497565]" : model.status === "Review" ? "bg-[#f8f0df] text-[#876f36]" : "bg-[#eef1ef] text-[#6e7b76]"}`}>{model.status}</span></span>
          <span className="font-mono text-[11px] text-[#71827a]">{model.duration} min · {model.sites} sites</span><ChevronRight className="hidden h-4 w-4 text-[#90a39a] sm:block" />
          <span className="sr-only">Open {model.name} profile, catalog row {index + 1}</span>
        </button>)}
      </div> : <div className="px-6 py-14 text-center" data-testid="wash-models-empty-state"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#edf5ef] text-[#558578]"><Search size={19} /></div><h3 className="mt-4 text-sm font-semibold text-[#405752]">No models match this view</h3><p className="mt-1 text-xs text-[#87958f]">Adjust the search or filters to see more of the catalog.</p><button type="button" onClick={() => { setSearch(""); setCategory("All categories"); setStatus("All statuses"); }} className="mt-4 text-xs font-bold text-[#39766a] underline" data-testid="button-clear-wash-model-filters">Clear filters</button></div>}
    </section>
    {showCreate && <CreateDialog onClose={() => setShowCreate(false)} onCreate={(model) => { localModels = [model, ...localModels]; setVersion((v) => v + 1); setShowCreate(false); setLocation(`/wash-models/${model.id}`); }} />}
  </AppFrame>;
}

function CreateDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (model: Model) => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState("Core wash");
  const [error, setError] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanName || !cleanCode || !category) { setError("Name, model code and category are required."); return; }
    if (!/^[A-Z0-9]{2,5}$/.test(cleanCode)) { setError("Use a 2–5 character code with letters or numbers."); return; }
    if (localModels.some((item) => item.code === cleanCode || item.name.toLowerCase() === cleanName.toLowerCase())) { setError("That model name or code already exists in this local sample."); return; }
    onCreate({ id: `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`, code: cleanCode, name: cleanName, category, status: "Draft", summary: "New local sample model. Add service, workflow and site rules in this preview.", vehicles: ["Car"], modes: ["Manual"], duration: 30, sites: 0, services: [], steps: [], staff: "To be defined", equipment: "To be defined", space: "To be defined", price: "Reference pending", volume: "—", rating: "—" });
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172c2c]/45 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="create-model-heading" className="w-full max-w-lg rounded-2xl border border-[#d8e4de] bg-[#fbfdfb] p-5 shadow-2xl sm:p-7" data-testid="dialog-create-wash-model">
    <div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#558578]">Local-only flow</p><h2 id="create-model-heading" className="mt-1 text-xl font-semibold tracking-tight text-[#294447]">Create Wash Model</h2><p className="mt-1 text-xs text-[#81918a]">Adds a draft to this in-memory preview only.</p></div><button type="button" onClick={onClose} className="rounded-lg p-2 text-[#71847c] hover:bg-[#eef4ef]" aria-label="Close create form" data-testid="button-close-create-model"><X size={17} /></button></div>
    <form onSubmit={submit} className="mt-6 space-y-4"><label className="block text-[11px] font-bold text-[#62766d]">Model name <span className="text-[#b46d55]">*</span><input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Express Plus" className={`${fieldClass} mt-1.5`} data-testid="input-create-model-name" /></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="block text-[11px] font-bold text-[#62766d]">Model code <span className="text-[#b46d55]">*</span><input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. EP" maxLength={5} className={`${fieldClass} mt-1.5 font-mono uppercase`} data-testid="input-create-model-code" /></label><label className="block text-[11px] font-bold text-[#62766d]">Category <span className="text-[#b46d55]">*</span><select required value={category} onChange={(e) => setCategory(e.target.value)} className={`${fieldClass} mt-1.5`} data-testid="select-create-model-category">{["Core wash", "Self-service", "Convenience", "Detailing", "Premium care", "Specialty"].map((v) => <option key={v}>{v}</option>)}</select></label></div>
      {error && <p className="rounded-lg border border-[#edd6ce] bg-[#fff5f1] px-3 py-2 text-xs text-[#9b5949]" role="alert" data-testid="create-model-validation">{error}</p>}
      <div className="flex flex-col-reverse gap-2 border-t border-[#e6ede8] pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#d8e4de] px-4 text-xs font-semibold text-[#5f746d] hover:bg-[#f2f7f3]" data-testid="button-cancel-create-model">Cancel</button><button type="submit" className="h-10 rounded-lg bg-[#176c70] px-4 text-xs font-bold text-white hover:bg-[#105b60]" data-testid="button-submit-create-model">Add local draft</button></div>
    </form>
  </section></div>;
}

export function WashModelProfilePage() {
  const { id = "" } = useParams<{ id: string }>();
  const [tab, setTab] = useState<Tab>("Overview");
  const model = localModels.find((item) => item.id === id);
  if (!model) return <AppFrame><section className="rounded-2xl border border-dashed border-[#cfddd5] bg-white p-10 text-center"><h1 className="text-lg font-semibold text-[#30494a]">Model not found in this sample</h1><p className="mt-2 text-xs text-[#84938c]">Return to the catalog and choose a listed model.</p><Link href="/wash-models" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#176c70] px-4 py-2.5 text-xs font-bold text-white" data-testid="link-back-to-wash-models"><ArrowLeft size={14} />Catalog</Link></section></AppFrame>;
  return <AppFrame>
    <div className="mb-4"><Link href="/wash-models" className="inline-flex items-center gap-2 text-xs font-semibold text-[#608077] hover:text-[#176c70]" data-testid="link-profile-back"><ArrowLeft size={14} />Back to catalog</Link></div>
    <section className="relative mb-5 overflow-hidden rounded-2xl border border-[#c9ddd2] bg-[#e8f2eb] px-5 py-5 sm:px-7 sm:py-6" data-testid="wash-model-profile-header"><div className="pointer-events-none absolute -right-12 -top-24 h-64 w-64 rounded-full border border-[#c5d9ce] before:absolute before:inset-7 before:rounded-full before:border before:border-[#c5d9ce] after:absolute after:inset-14 after:rounded-full after:border after:border-[#c5d9ce]" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#4a8177]">Configuration / Wash Models / {model.code} / local sample</p><div className="mt-2 flex flex-wrap items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-xl bg-[#1a6264] font-mono text-sm font-bold text-white">{model.code}</span><div><h1 className="text-[clamp(1.8rem,4vw,2.5rem)] font-semibold leading-tight tracking-[-.05em] text-[#20383a]" data-testid="text-wash-model-name">{model.name}</h1><p className="mt-1 text-xs text-[#657c77]">{model.category} · reusable network model · updated 12 Jun 2025</p></div></div><p className="mt-4 max-w-2xl text-sm leading-6 text-[#61776f]">{model.summary}</p></div><div className="flex flex-wrap gap-2"><Pill tone={model.status === "Active" ? "mint" : "gold"}>{model.status}</Pill><Pill tone="gray">Central catalog rule</Pill></div></div>
    </section>
    <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Model summary metrics">
      {[[<Clock3 size={15} />, "Target duration", `${model.duration} min`], [<MapPin size={15} />, "Assigned sites", String(model.sites)], [<CircleDollarSign size={15} />, "Reference price", model.price], [<Activity size={15} />, "Sample rating", model.rating]].map(([icon, label, value], i) => <div key={String(label)} className="rounded-xl border border-[#dce7e1] bg-white p-4" data-testid={`profile-metric-${i}`}><div className="flex items-center gap-2 text-[#578579]">{icon}<span className="text-[9px] font-bold uppercase tracking-[.1em] text-[#83948c]">{label}</span></div><p className="mt-2 font-mono text-xl font-semibold tracking-[-.04em] text-[#30494a]">{value}</p><p className="mt-1 text-[9px] text-[#93a099]">Fictional preview value</p></div>)}
    </section>
    <section className="overflow-hidden rounded-xl border border-[#dce7e1] bg-white">
      <nav className="flex gap-1 overflow-x-auto border-b border-[#e4ece7] bg-[#f8fbf9] p-2" role="tablist" aria-label="Wash Model 360 tabs" data-testid="wash-model-profile-tabs">{tabs.map((item) => <button type="button" key={item} role="tab" aria-selected={tab === item} onClick={() => setTab(item)} className={`shrink-0 rounded-lg px-3 py-2 text-[11px] font-semibold transition ${tab === item ? "bg-[#176c70] text-white shadow-sm" : "text-[#6e827a] hover:bg-white"}`} data-testid={`tab-wash-model-${item.toLowerCase().replaceAll(" ", "-")}`}>{item}</button>)}</nav>
      <div className="p-4 sm:p-6" role="tabpanel" data-testid={`panel-wash-model-${tab.toLowerCase().replaceAll(" ", "-")}`}>{renderProfileTab(model, tab)}</div>
    </section>
  </AppFrame>;
}

function renderProfileTab(model: Model, tab: Tab) {
  if (tab === "Overview") return <div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
    <div><SectionLabel icon={<Sparkles size={15} />} title="Model definition" /><p className="mt-3 max-w-2xl text-sm leading-6 text-[#657a73]">{model.summary} It is governed centrally and consumed by site-level configuration without changing local hours, zones, lanes or bay assignments.</p><div className="mt-5 grid gap-3 sm:grid-cols-2"><InfoBlock title="Supported vehicle types" values={model.vehicles} /><InfoBlock title="Wash modes" values={model.modes} /></div></div>
    <div className="rounded-xl border border-[#e1e9e4] bg-[#f8fbf9] p-4"><SectionLabel icon={<Layers3 size={15} />} title="Process at a glance" /><div className="mt-4 space-y-3">{model.steps.slice(0, 4).map((step, i) => <div key={step.name} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#e3efe7] font-mono text-[10px] font-bold text-[#4b7d6e]">{String(i + 1).padStart(2, "0")}</span><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#405651]">{step.name}</p><p className="mt-1 text-[10px] text-[#87968f]">{step.duration} min · {step.owner}</p></div></div>)}{!model.steps.length && <p className="text-xs text-[#82918a]">Workflow steps have not been defined for this local draft.</p>}</div></div>
    <div className="lg:col-span-2"><SectionLabel icon={<ShieldCheck size={15} />} title="Operational footprint" /><div className="mt-3 grid gap-3 sm:grid-cols-3"><InfoBlock title="Staffing" values={[model.staff]} /><InfoBlock title="Equipment" values={[model.equipment]} /><InfoBlock title="Space" values={[model.space]} /></div></div>
  </div>;
  if (tab === "Services") return <div><TitleLine title="Mapped services" meta={`${model.services.length} service links · central rules`} /><DataTable headers={["Service", "Service family", "Vehicle fit", "Link status"]} rows={model.services.map((name, i) => [name, ["Exterior care", "Finishing", "Interior care"][i % 3], model.vehicles.slice(0, 2).join(" · "), "Mapped"])} empty="No service mappings yet. Configure this draft in the service mapping preview." /></div>;
  if (tab === "Workflow") return <div><TitleLine title="Ordered process" meta={`${model.steps.length} steps · ${model.duration} min target`} /><div className="space-y-2">{model.steps.map((step, i) => <div key={step.name} className="grid gap-3 rounded-xl border border-[#e2ebe6] p-3 sm:grid-cols-[42px_1fr_110px_150px] sm:items-center"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#edf5ef] font-mono text-xs font-bold text-[#4e7c6e]">{String(i + 1).padStart(2, "0")}</span><div><p className="text-xs font-semibold text-[#405651]">{step.name}</p><p className="mt-1 text-[10px] text-[#88968f]">Standard process step</p></div><span className="font-mono text-xs text-[#54796b]">{step.duration} min</span><span className="text-xs text-[#75867e]">{step.owner}</span></div>)}{!model.steps.length && <EmptyInline text="Workflow is not defined for this draft yet." />}</div></div>;
  if (tab === "Requirements") return <div><TitleLine title="Resource requirements" meta="Minimum operating prerequisites" /><div className="grid gap-3 sm:grid-cols-3"><Requirement title="People" value={model.staff} icon={<UsersRound size={17} />} /><Requirement title="Equipment" value={model.equipment} icon={<WashingMachine size={17} />} /><Requirement title="Space" value={model.space} icon={<MapPin size={17} />} /></div><div className="mt-4 rounded-lg border border-[#e7ece7] bg-[#f8faf8] p-4 text-xs leading-5 text-[#74847d]">Site eligibility, staffing availability and equipment readiness are examples only. Site-specific operating setup remains in Location Setup.</div></div>;
  if (tab === "Pricing Reference") return <div><TitleLine title="Reference pricing" meta="Illustrative guide · not a live price list" /><div className="grid gap-4 lg:grid-cols-[.8fr_1.2fr]"><div className="rounded-xl border border-[#dce7e1] bg-[#f8fbf9] p-5"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#7c9087]">Indicative range</p><p className="mt-3 font-mono text-3xl font-semibold tracking-[-.05em] text-[#335f55]">{model.price}</p><p className="mt-2 text-xs leading-5 text-[#7a8b83]">Reference values in Vietnamese đồng (₫). Site pricing is independent and is not configured from this preview.</p></div><DataTable headers={["Vehicle segment", "Base reference", "Typical add-on", "Scope"]} rows={model.vehicles.map((vehicle, i) => [vehicle, ["120,000 ₫", "160,000 ₫", "220,000 ₫"][i % 3], ["Wheel care", "Cabin refresh", "Protectant"][i % 3], "Network guide"])} /></div></div>;
  if (tab === "Assigned Sites") return <div><TitleLine title="Assigned sites" meta={`${model.sites} sample locations · local listing`} /><DataTable headers={["Site", "Location", "Partner", "Assignment"]} rows={sites.slice(0, Math.min(5, Math.max(model.sites, 2))).map((site, i) => [site[1], `${site[2]} · ${site[0]}`, site[3], i === 4 ? "Pilot" : "Enabled"])} /><p className="mt-3 text-[10px] text-[#87968e]">These central catalog associations are fictional. Location Setup is the connected workflow for site-specific model assignments.</p></div>;
  if (tab === "Performance") return <div><TitleLine title="Network performance" meta="Rolling 30-day illustration" /><div className="grid gap-3 md:grid-cols-3"><PerformanceMetric title="Completed washes" value={model.volume} detail="Sample volume across assigned sites" /><PerformanceMetric title="Customer rating" value={model.rating === "—" ? "—" : `${model.rating} / 5`} detail="Fictional feedback average" /><PerformanceMetric title="Median duration" value={`${Math.max(8, model.duration - 3)} min`} detail={`Target duration ${model.duration} min`} /></div><div className="mt-4 rounded-xl border border-[#e2ebe6] p-4"><p className="text-xs font-semibold text-[#435a53]">Service mix by week</p><div className="mt-4 flex h-28 items-end gap-2 border-b border-l border-[#e4ece7] px-2 pb-2">{[42, 56, 48, 69, 63, 84, 72, 91, 76, 88, 67, 94].map((n, i) => <div key={i} className="flex-1 rounded-t-sm bg-[#79a992]" style={{ height: `${n}%`, opacity: .45 + n / 200 }} />)}</div><p className="mt-2 text-[9px] text-[#94a098]">Indexed activity · sample chart only</p></div></div>;
  return <div><TitleLine title="Activity history" meta="Recent catalog events · fictional" /><div className="divide-y divide-[#edf1ee]">{[["12 Jun 2025 · 10:42", "Model definition reviewed", "Morgan Lee · Platform configuration"], ["04 Jun 2025 · 15:08", "Service mapping updated", "Avery Tran · Service catalog"], ["28 May 2025 · 09:16", "Assigned to sample sites", "WashConnect system · local fixture"]].map(([when, event, actor], i) => <div key={event} className="flex gap-3 py-4" data-testid={`wash-model-history-${i}`}><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#6d9d88]" /><div className="flex-1"><p className="text-xs font-semibold text-[#405651]">{event}</p><p className="mt-1 text-[10px] text-[#87968f]">{actor}</p></div><span className="font-mono text-[9px] text-[#8c9992]">{when}</span></div>)}</div></div>;
}
function SectionLabel({ icon, title }: { icon: ReactNode; title: string }) { return <h2 className="flex items-center gap-2 text-sm font-semibold text-[#354f49]"><span className="text-[#568779]">{icon}</span>{title}</h2>; }
function InfoBlock({ title, values }: { title: string; values: string[] }) { return <div className="rounded-xl border border-[#e2ebe6] bg-white p-4"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#81928a]">{title}</p><div className="mt-2 flex flex-wrap gap-1.5">{values.map((v) => <Pill key={v} tone="gray">{v}</Pill>)}</div></div>; }
function TitleLine({ title, meta }: { title: string; meta: string }) { return <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><h2 className="text-sm font-semibold text-[#354f49]">{title}</h2><span className="text-[10px] text-[#8b9992]">{meta}</span></div>; }
function DataTable({ headers, rows, empty }: { headers: string[]; rows: string[][]; empty?: string }) { return rows.length ? <div className="overflow-x-auto rounded-xl border border-[#e1e9e4]"><table className="w-full min-w-[580px] text-left"><thead><tr className="bg-[#f3f7f4]">{headers.map((h) => <th key={h} className="px-4 py-3 text-[9px] font-bold uppercase tracking-[.11em] text-[#71837b]">{h}</th>)}</tr></thead><tbody className="divide-y divide-[#edf1ee]">{rows.map((row, i) => <tr key={`${row[0]}-${i}`}>{row.map((cell, j) => <td key={j} className={`px-4 py-3 text-xs ${j === 0 ? "font-semibold text-[#405650]" : "text-[#788880]"}`}>{cell}</td>)}</tr>)}</tbody></table></div> : <EmptyInline text={empty ?? "No sample rows to show."} />; }
function EmptyInline({ text }: { text: string }) { return <div className="rounded-xl border border-dashed border-[#d8e4dc] bg-[#fafcf9] px-5 py-10 text-center text-xs text-[#829189]">{text}</div>; }
function Requirement({ title, value, icon }: { title: string; value: string; icon: ReactNode }) { return <div className="rounded-xl border border-[#e1e9e4] bg-white p-4"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#edf5ef] text-[#548578]">{icon}</span><p className="mt-3 text-[9px] font-bold uppercase tracking-[.12em] text-[#83928b]">{title}</p><p className="mt-1 text-xs leading-5 text-[#435a53]">{value}</p></div>; }
function PerformanceMetric({ title, value, detail }: { title: string; value: string; detail: string }) { return <div className="rounded-xl border border-[#e1e9e4] bg-white p-4"><p className="text-[9px] font-bold uppercase tracking-[.11em] text-[#83928b]">{title}</p><p className="mt-3 font-mono text-2xl font-semibold text-[#365f55]">{value}</p><p className="mt-1 text-[10px] text-[#8b9992]">{detail}</p></div>; }

const configPages: Record<string, { title: string; eyebrow: string; description: string; focus: string; headers: string[]; rows: string[][] }> = {
  "/wash-model-categories": {
    title: "Wash Model Categories", eyebrow: "Configuration / taxonomy",
    description: "A central taxonomy for grouping reusable wash models. Categories are catalog metadata, not site operating zones.",
    focus: "Category catalog", headers: ["Category", "Models", "Purpose", "Governance"],
    rows: [["Core wash", "MW · AW · HY", "Primary exterior wash formats", "Platform managed"], ["Self-service", "SSW", "Customer-operated wash", "Platform managed"], ["Detailing", "DW", "Deep-care and finish services", "Platform managed"], ["Premium care", "PW", "High-touch wash experiences", "Platform managed"], ["Specialty", "MC", "Vehicle-specific process", "Platform managed"], ["Convenience", "MB", "On-location service model", "Platform managed"]],
  },
  "/wash-model-service-mapping": {
    title: "Service Mapping", eyebrow: "Configuration / service relationships",
    description: "Review which service catalog items belong to each reusable model. Site service availability remains a separate operational decision.",
    focus: "Service relationships", headers: ["Wash model", "Service", "Service family", "Vehicle fit", "Mapping"],
    rows: [["Manual Wash · MW", "Exterior hand wash", "Exterior care", "Car · SUV", "Mapped"], ["Manual Wash · MW", "Wheel & tire clean", "Finishing", "Car · SUV", "Mapped"], ["Automatic Wash · AW", "Undercarriage rinse", "Exterior care", "Car · SUV", "Mapped"], ["Premium Wash · PW", "Paint protectant", "Finishing", "Car · SUV", "Mapped"], ["Detailing Wash · DW", "Interior deep clean", "Interior care", "Car · Van", "Mapped"], ["Motorcycle Wash · MC", "Gentle body wash", "Specialty", "Motorcycle", "Mapped"]],
  },
  "/wash-model-workflow": {
    title: "Wash Model Workflow", eyebrow: "Configuration / process",
    description: "Inspect ordered model steps and target duration. This central process template does not set local opening hours, lanes, bays or shift coverage.",
    focus: "Workflow templates", headers: ["Model", "Step", "Order", "Target", "Owner"],
    rows: [["Manual Wash · MW", "Vehicle intake & condition check", "01", "4 min", "Service advisor"], ["Manual Wash · MW", "Pre-rinse & foam", "02", "6 min", "Wash technician"], ["Manual Wash · MW", "Two-bucket hand wash", "03", "12 min", "Wash technician"], ["Manual Wash · MW", "Dry, wheels & quality check", "04", "10 min", "Finishing crew"], ["Automatic Wash · AW", "Queue & vehicle alignment", "01", "2 min", "Attendant"], ["Automatic Wash · AW", "Pre-soak & wash cycle", "02", "6 min", "Equipment"]],
  },
  "/wash-model-requirements": {
    title: "Wash Model Requirements", eyebrow: "Configuration / readiness",
    description: "Minimum staff, equipment and space assumptions help assess site compatibility without replacing local bay and equipment setup.",
    focus: "Resource requirements", headers: ["Model", "Staffing", "Equipment", "Space", "Readiness"],
    rows: [["Manual Wash · MW", "2 technicians", "Foam cannon, pressure washer", "1 manual bay", "Defined"], ["Automatic Wash · AW", "1 attendant", "In-bay automatic system", "1 automatic bay", "Defined"], ["Self-Service · SSW", "Customer + attendant", "Metered wand, foam brush", "1 self-service bay", "Defined"], ["Detailing Wash · DW", "2 detail technicians", "Extractor, polishers", "1 detailing bay", "Defined"], ["Mobile Wash · MB", "2 mobile technicians", "Waterless mobile kit", "Assigned parking zone", "Review"]],
  },
  "/wash-model-site-assignment": {
    title: "Wash Model Site Assignment", eyebrow: "Configuration / network coverage",
    description: "Illustrative central model coverage across fictional sites. The connected Location Setup workflow continues to manage site-specific assignments and operating configuration.",
    focus: "Sample site associations", headers: ["Site", "Market", "Partner", "Wash model", "Central link"],
    rows: sites.flatMap((site, i) => [[site[1], `${site[2]} · ${site[0]}`, site[3], ["Manual Wash · MW", "Automatic Wash · AW", "Premium Wash · PW"][i % 3], i === 4 ? "Pilot" : "Enabled"], [site[1], `${site[2]} · ${site[0]}`, site[3], ["Detailing Wash · DW", "Self-Service · SSW", "Hybrid Wash · HY"][i % 3], "Enabled"]]),
  },
};

export function WashModelConfigurationPage() {
  const [path] = useLocation();
  const config = configPages[path] ?? configPages["/wash-model-categories"];
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("All links");
  const rows = useMemo(() => config.rows.filter((row) =>
    row.join(" ").toLowerCase().includes(query.toLowerCase()) &&
    (status === "All links" || row[row.length - 1] === status),
  ), [config, query, status]);
  return <AppFrame>
    <PageHead eyebrow={config.eyebrow} title={config.title} description={config.description} />
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_285px]">
      <section className="overflow-hidden rounded-xl border border-[#dce7e1] bg-white">
        <div className="flex flex-col gap-3 border-b border-[#e5ede8] bg-[#f9fbf9] p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-[#30494a]">{config.focus}</h2><p className="mt-1 text-[10px] text-[#87958f]">Local fixtures · {config.rows.length} sample records</p></div><div className="grid gap-2 sm:grid-cols-[minmax(180px,260px)_140px]"><label className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#84968e]" /><input value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} pl-9`} placeholder="Search this view" aria-label={`Search ${config.focus}`} data-testid="input-wash-model-config-search" /></label><select value={status} onChange={(e) => setStatus(e.target.value)} className={fieldClass} aria-label="Filter links" data-testid="select-wash-model-config-filter"><option>All links</option>{Array.from(new Set(config.rows.map((row) => row[row.length - 1]))).map((item) => <option key={item}>{item}</option>)}</select></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[670px] text-left"><thead><tr className="bg-[#f4f8f5]">{config.headers.map((heading) => <th key={heading} className="px-4 py-3 text-[9px] font-bold uppercase tracking-[.1em] text-[#71837b]">{heading}</th>)}</tr></thead><tbody className="divide-y divide-[#edf1ee]">{rows.map((row, i) => <tr key={`${row[0]}-${i}`} className={selected === row[0] ? "bg-[#eff7f1]" : ""}><td className="px-4 py-3">{row.map((cell, j) => <button type="button" key={j} onClick={() => setSelected(row[0])} className={`block max-w-[280px] truncate text-left ${j === 0 ? "text-xs font-semibold text-[#405650] hover:text-[#176c70]" : "hidden"}`} data-testid={`button-config-row-${i}`}>{cell}</button>)}</td>{row.slice(1).map((cell, j) => <td key={j} className="px-4 py-3 text-xs text-[#788880]">{j === row.length - 2 ? <Pill tone={cell === "Review" || cell === "Pilot" ? "gold" : "mint"}>{cell}</Pill> : cell}</td>)}</tr>)}</tbody></table></div>
        {!rows.length && <div className="p-10 text-center text-xs text-[#85938c]" data-testid="wash-model-config-empty">No sample records match those filters.</div>}
        <div className="border-t border-[#edf1ee] px-4 py-3 text-[10px] text-[#89968f]">Showing {rows.length} of {config.rows.length} fictional records</div>
      </section>
      <aside className="h-fit rounded-xl border border-[#dce7e1] bg-white p-4" data-testid="wash-model-config-detail">
        <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#548579]">Selection detail</p>
        <h2 className="mt-2 text-sm font-semibold text-[#30494a]">{selected || "Choose a row"}</h2>
        <p className="mt-2 text-xs leading-5 text-[#819089]">{selected ? "Selected record is a fictional local fixture. Any changes are limited to this preview and have no downstream site effect." : "Select a table row to inspect its local sample context."}</p>
        <div className="mt-4 space-y-2 border-t border-[#e9efeb] pt-3 text-[10px]"><p className="flex justify-between"><span className="text-[#8a9891]">Scope</span><b className="text-[#59756b]">Central catalog</b></p><p className="flex justify-between"><span className="text-[#8a9891]">Source</span><b className="text-[#59756b]">Local sample</b></p><p className="flex justify-between"><span className="text-[#8a9891]">Site operations</span><b className="text-[#59756b]">Unchanged</b></p></div>
        <Link href="/location-setup" className="mt-4 flex items-center justify-between rounded-lg border border-[#dce7e1] bg-[#f8fbf9] px-3 py-2.5 text-[10px] font-semibold text-[#57786d] hover:bg-[#eff6f1]" data-testid="link-location-setup"><span>Open Location Setup</span><ChevronRight size={14} /></Link>
      </aside>
    </div>
  </AppFrame>;
}
