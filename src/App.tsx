import { useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import HomePage from './components/HomePage';
import ApplyFlow from './components/ApplyFlow';
import SuccessPage from './components/SuccessPage';
import LoadingScreen from './components/LoadingScreen';
import AdminPage from './components/AdminPage';
import DiscordAuthGate from './components/DiscordAuthGate';
import { supabase } from './lib/supabase';
import { useFeatureFlags, isFeatureEnabled } from './lib/featureFlags';

type Page = 'home' | 'apply' | 'success' | 'admin';

function App() {
  const [page, setPage] = useState<Page>('home');
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Preparing your application...');
  const { flags, loading: flagsLoading } = useFeatureFlags();
  const applicationsOpen = isFeatureEnabled(flags, 'applications_open', flagsLoading);
  const showAdminLink = isFeatureEnabled(flags, 'show_admin_link_on_homepage', flagsLoading);

  // Allow deep-linking directly to /admin
  useEffect(() => {
    if (window.location.pathname.replace(/\/$/, '') === '/admin') {
      setPage('admin');
    }
  }, []);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const navigate = (p: 'home' | 'apply' | 'admin') => {
    if (p === 'apply' || p === 'admin') {
      setLoadingMessage(
        p === 'admin' ? 'Loading staff login...' : 'Preparing your application...'
      );
      setLoading(true);
      setTimeout(() => {
        setLoading(false);
        setPage(p);
        scrollToTop();
        window.history.replaceState(null, '', p === 'admin' ? '/admin' : '/');
      }, 1500);
      return;
    }
    setPage(p);
    scrollToTop();
    window.history.replaceState(null, '', '/');
  };

  return (
    <DiscordAuthGate>
      {(session, isAdmin) => (
        <div className="min-h-screen-safe bg-forest-900 text-white antialiased">
          {loading && <LoadingScreen message={loadingMessage} />}

          {page !== 'success' && page !== 'admin' && (
            <Navbar
              onNavigate={navigate}
              currentPage={page}
              discordUser={session.user}
              onSignOut={() => supabase.auth.signOut()}
            />
          )}

          {page === 'home' && (
            <HomePage
              onApply={() => navigate('apply')}
              onAdmin={isAdmin && showAdminLink ? () => navigate('admin') : undefined}
            />
          )}
          {page === 'apply' && (
            <ApplyFlow
              session={session}
              applicationsOpen={applicationsOpen}
              onSuccess={() => { setPage('success'); scrollToTop(); }}
              onBack={() => navigate('home')}
            />
          )}
          {page === 'success' && <SuccessPage onHome={() => navigate('home')} />}
          {page === 'admin' && <AdminPage onBack={() => navigate('home')} isAdmin={isAdmin} />}
        </div>
      )}
    </DiscordAuthGate>
  );
}

export default App;
