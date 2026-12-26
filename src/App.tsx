import React, { useState } from 'react';
import { AppProvider, useApp } from './lib/AppContext';
import { LoginView } from './components/LoginView';
import { Layout, type PageKey } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { LedgerPage } from './pages/LedgerPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { BankImportPage } from './pages/BankImportPage';
import { NoticesPage } from './pages/NoticesPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { ContractsPage } from './pages/ContractsPage';
import { MeetingsPage } from './pages/MeetingsPage';
import { FacilitiesPage } from './pages/FacilitiesPage';
import { CommunityPage } from './pages/CommunityPage';
import { FlatsPage } from './pages/FlatsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SecurityPage } from './pages/SecurityPage';
import { SettingsPage } from './pages/SettingsPage';
import { MorePage } from './pages/MorePage';

const AppShell: React.FC = () => {
  const { user, loading } = useApp();
  const [page, setPage] = useState<PageKey>('home');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[#134e4a] font-semibold" style={{ background: 'var(--bg)' }}>
        Loading Kuzhu Kanakku…
      </div>
    );
  }

  if (!user) return <LoginView />;

  const renderPage = () => {
    switch (page) {
      case 'home': return <HomePage onNavigate={setPage} />;
      case 'ledger': return <LedgerPage />;
      case 'expenses': return <ExpensesPage />;
      case 'bank': return <BankImportPage />;
      case 'notices': return <NoticesPage />;
      case 'complaints': return <ComplaintsPage />;
      case 'contracts': return <ContractsPage />;
      case 'meetings': return <MeetingsPage />;
      case 'facilities': return <FacilitiesPage />;
      case 'community': return <CommunityPage />;
      case 'flats': return <FlatsPage />;
      case 'reports': return <ReportsPage />;
      case 'security': return <SecurityPage />;
      case 'settings': return <SettingsPage />;
      case 'more': return <MorePage onNavigate={setPage} />;
      default: return <HomePage onNavigate={setPage} />;
    }
  };

  return (
    <Layout active={page} onNavigate={setPage}>
      {renderPage()}
    </Layout>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
