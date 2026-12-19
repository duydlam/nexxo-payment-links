// nexxo-fp: efa98497

import { useCallback, useEffect, useState } from 'react';
import { Alert, CssBaseline, Snackbar, ThemeProvider } from '@mui/material';
import { AuthScreen } from './auth-screen';
import { Checkout } from './checkout';
import { Invoices } from './invoices';
import { Reconciliations } from './reconciliations';
import { Shell } from './shell';
import { useSession } from './session';
import { errorMessage } from './api';
import { theme } from './theme';

export function App() {
  const [path, setPath] = useState(window.location.pathname);
  const isPublic = path === '/pay' || path.startsWith('/pay/');
  const { session, accept, logout } = useSession(!isPublic);
  const [logoutError, setLogoutError] = useState('');

  const navigate = useCallback((next: string) => {
    if (window.location.pathname !== next) window.history.pushState({}, '', next);
    setPath(next);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  async function signOut() {
    try {
      await logout();
      navigate('/');
    } catch (caught) {
      setLogoutError(errorMessage(caught));
    }
  }

  const page = path === '/reconciliations' ? 'reconciliations' : 'invoices';
  const token = isPublic ? path.slice('/pay/'.length) : '';

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {isPublic ? (
        <Checkout key={token} token={token} />
      ) : session ? (
        <Shell
          key={session.sessionId}
          session={session}
          page={page}
          navigate={navigate}
          onLogout={() => void signOut()}
        >
          {page === 'invoices' ? <Invoices session={session} /> : <Reconciliations />}
        </Shell>
      ) : (
        <AuthScreen
          key={path === '/register' ? 'register' : 'login'}
          register={path === '/register'}
          navigate={navigate}
          onSession={accept}
        />
      )}
      <Snackbar open={!!logoutError} autoHideDuration={5000} onClose={() => setLogoutError('')}>
        <Alert severity="error" onClose={() => setLogoutError('')}>
          {logoutError}
        </Alert>
      </Snackbar>
    </ThemeProvider>
  );
}

export default App;
