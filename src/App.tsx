import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { ClientLayout, OfficeLayout, RequireClient } from "@/components/AuthLayout";
import { trpc } from "@/providers/trpc";
import Home from "@/pages/Home";
import Login from "@/pages/Login";
import Signup from "@/pages/Signup";
import NotFound from "@/pages/NotFound";
import SubmittedPage from "@/pages/SubmittedPage";
import DashboardPage from "@/pages/DashboardPage";
import IntakePage from "@/pages/IntakePage";
import NewClientPage from "./pages/NewClientPage";
import CasesPage from "@/pages/CasesPage";
import DocumentsPage from "@/pages/DocumentsPage";
import CallsPage from "@/pages/CallsPage";
import LearningPage, { VideosPage } from "@/pages/LearningPage";
import WorkspacePage from "@/pages/WorkspacePage";
import AuditPage from "@/pages/AuditPage";
import DisputesPage from "@/pages/DisputesPage";
import CaselawPage from "@/pages/CaselawPage";
import OperatorPage from "@/pages/OperatorPage";
import OutputPage from "@/pages/OutputPage";
import TemplatePage from "@/pages/TemplatePage";
import AdminPage from "@/pages/AdminPage";
import FcbaPage from "@/pages/FcbaPage";
import RepoPage from "@/pages/RepoPage";
import AccountPage from "@/pages/AccountPage";
import AgentPage from "@/pages/AgentPage";
import LawsuitPage from "@/pages/LawsuitPage";
import AboutPage from "@/pages/AboutPage";
import TeamPage from "@/pages/TeamPage";
import ServicesPage from "@/pages/ServicesPage";
import ServicePage from "@/pages/ServicePage";

const file = (page: ReactNode) => <RequireClient>{page}</RequireClient>;

/** Portal home: a client with an open lawsuit lands on their breakdown video; everyone else on intake. */
function PortalHome() {
  const cases = trpc.portal.listCases.useQuery();
  if (cases.isLoading) return null;
  return <Navigate to={cases.data?.some((c) => c.status !== "closed") ? "/portal/lawsuit" : "/portal/intake"} replace />;
}
const toIntake = <Navigate to="/portal/intake" replace />;

export default function App() {
  return <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/team" element={<TeamPage />} />
    <Route path="/services" element={<ServicesPage />} />
    <Route path="/services/:slug" element={<ServicePage />} />
    <Route path="/login" element={<Login />} />
    <Route path="/signup" element={<Signup />} />
    <Route path="/submitted" element={<SubmittedPage />} />

    {/* Client portal: intake (with the scanner), call log, learn, account. */}
    <Route path="/portal" element={<ClientLayout />}>
      <Route index element={<PortalHome />} />
      <Route path="intake" element={<IntakePage />} />
      <Route path="lawsuit" element={<LawsuitPage />} />
      <Route path="calls" element={<CallsPage />} />
      <Route path="learn" element={<LearningPage />} />
      <Route path="videos" element={<VideosPage />} />
      <Route path="account" element={<AccountPage />} />
      <Route path="scanner" element={<Navigate to="/portal/intake?tab=scan" replace />} />
      {/* Moved to the back office; old links land on the client intake. */}
      {["cases", "documents", "repossession", "billing-error", "audit", "disputes", "caselaw", "operator", "output", "templates", "workspace", "admin"].map((p) => <Route key={p} path={p} element={toIntake} />)}
    </Route>

    {/* Back office (staff): pick a client, then work on that client's file. */}
    <Route path="/office" element={<OfficeLayout />}>
      <Route index element={<AdminPage />} />
      <Route path="overview" element={file(<DashboardPage />)} />
      <Route path="agent" element={file(<AgentPage />)} />
      <Route path="new" element={<NewClientPage />} />
      <Route path="intake" element={file(<IntakePage office />)} />
      <Route path="cases" element={file(<CasesPage />)} />
      <Route path="lawsuit" element={file(<LawsuitPage office />)} />
      <Route path="documents" element={file(<DocumentsPage />)} />
      <Route path="billing-error" element={file(<FcbaPage />)} />
      <Route path="audit" element={file(<AuditPage />)} />
      <Route path="disputes" element={file(<DisputesPage />)} />
      <Route path="caselaw" element={file(<CaselawPage />)} />
      <Route path="operator" element={file(<OperatorPage />)} />
      <Route path="templates" element={file(<TemplatePage />)} />
      <Route path="output" element={file(<OutputPage />)} />
      <Route path="calls" element={file(<CallsPage />)} />
      <Route path="repossession" element={file(<RepoPage />)} />
      <Route path="workspace" element={<WorkspacePage />} />
      <Route path="learn" element={<LearningPage />} />
      <Route path="videos" element={<VideosPage />} />
      <Route path="account" element={<AccountPage />} />
      <Route path="admin" element={<Navigate to="/office" replace />} />
      <Route path="scanner" element={<Navigate to="/office/intake?tab=scan" replace />} />
    </Route>
    <Route path="*" element={<NotFound />} />
  </Routes>;
}
