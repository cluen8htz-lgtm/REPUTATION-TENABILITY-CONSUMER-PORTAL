import { Outlet, Route, Routes } from "react-router";
import AuthLayout from "@/components/AuthLayout";
import Home from "@/pages/Home";
import Login from "@/pages/Login";
import Signup from "@/pages/Signup";
import NotFound from "@/pages/NotFound";
import DashboardPage from "@/pages/DashboardPage";
import IntakePage from "@/pages/IntakePage";
import CasesPage from "@/pages/CasesPage";
import DocumentsPage from "@/pages/DocumentsPage";
import CallsPage from "@/pages/CallsPage";
import { ScannerPage } from "@/pages/ScannerPage";
import LearningPage from "@/pages/LearningPage";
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

function PortalLayout() {
  return <AuthLayout><Outlet /></AuthLayout>;
}

export default function App() {
  return <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/login" element={<Login />} />
    <Route path="/signup" element={<Signup />} />
    <Route path="/portal" element={<PortalLayout />}>
      <Route index element={<DashboardPage />} />
      <Route path="intake" element={<IntakePage />} />
      <Route path="cases" element={<CasesPage />} />
      <Route path="documents" element={<DocumentsPage />} />
      <Route path="calls" element={<CallsPage />} />
      <Route path="scanner" element={<ScannerPage />} />
      <Route path="learn" element={<LearningPage />} />
      <Route path="audit" element={<AuditPage />} />
      <Route path="disputes" element={<DisputesPage />} />
      <Route path="caselaw" element={<CaselawPage />} />
      <Route path="operator" element={<OperatorPage />} />
      <Route path="output" element={<OutputPage />} />
      <Route path="templates" element={<TemplatePage />} />
      <Route path="workspace" element={<WorkspacePage />} />
      <Route path="admin" element={<AdminPage />} />
      <Route path="billing-error" element={<FcbaPage />} />
      <Route path="repossession" element={<RepoPage />} />
      <Route path="account" element={<AccountPage />} />
    </Route>
    <Route path="*" element={<NotFound />} />
  </Routes>;
}
