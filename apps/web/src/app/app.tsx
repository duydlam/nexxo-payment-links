// nexxo-fp: efa98497
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  CssBaseline,
  Stack,
  ThemeProvider,
  Typography,
  createTheme,
} from '@mui/material';

const theme = createTheme({ palette: { mode: 'light', primary: { main: '#255f4c' } } });
type DependencyHealth = { status: 'up' | 'down' };
type Health = {
  status: string;
  service?: string;
  info?: Record<string, DependencyHealth>;
  details?: Record<string, DependencyHealth>;
};
type RequestContext = { sub: string; email: string; role: string };

export function App({
  authDemoEnabled = import.meta.env.VITE_AUTH_DEMO_ENABLED === 'true',
}: { authDemoEnabled?: boolean } = {}) {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [requestContext, setRequestContext] = useState<RequestContext | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';
  const apiHealthy = health?.status === 'ok';

  const checkApi = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<Health>(`${apiBaseUrl}/health`, { timeout: 5000 });
      setHealth(response.data);
    } catch (caught) {
      const failureHealth = (caught as { response?: { data?: Health } })?.response?.data;
      if (failureHealth?.details) {
        setHealth(failureHealth);
        setError('A backend dependency check failed. Review the dependency statuses below.');
      } else {
        setHealth(null);
        setError('Could not reach the API. Check that the backend is running.');
      }
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  const createDemoToken = async () => {
    setAuthLoading(true);
    setAuthError(null);
    setRequestContext(null);
    try {
      const response = await axios.post<{ accessToken: string }>(`${apiBaseUrl}/auth/demo-token`);
      setAccessToken(response.data.accessToken);
    } catch {
      setAccessToken(null);
      setAuthError('Could not create a demo token. Check that local demo auth is enabled.');
    } finally {
      setAuthLoading(false);
    }
  };

  const readRequestContext = async () => {
    if (!accessToken) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const response = await axios.get<RequestContext>(`${apiBaseUrl}/auth/context`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      setRequestContext(response.data);
    } catch {
      setRequestContext(null);
      setAuthError('The protected request failed. The token may be invalid or expired.');
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    void checkApi();
  }, [checkApi]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: '100vh', bgcolor: '#f4f7f5', py: { xs: 6, md: 12 } }}>
        <Container maxWidth="sm">
          <Stack spacing={3}>
            <Box>
              <Typography variant="overline" color="primary.main" sx={{ fontWeight: 700 }}>
                NEXXO VENTURES
              </Typography>
              <Typography variant="h3" sx={{ fontWeight: 700, letterSpacing: '-0.04em' }}>
                Platform starter
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 1 }}>
                A clean frontend and backend foundation for the technical test.
              </Typography>
            </Box>
            <Card variant="outlined" sx={{ borderRadius: 3, boxShadow: '0 12px 40px #163c2b0a' }}>
              <CardContent sx={{ p: 3 }}>
                <Stack spacing={2}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography variant="h6" sx={{ fontWeight: 650 }}>
                      API connectivity
                    </Typography>
                    {loading ? (
                      <CircularProgress size={22} />
                    ) : (
                      <Chip
                        size="small"
                        label={health ? (apiHealthy ? 'Connected' : 'Unhealthy') : 'Checking'}
                        color={health ? (apiHealthy ? 'success' : 'error') : 'default'}
                      />
                    )}
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    Example request uses Axios against the NestJS health endpoint.
                  </Typography>
                  <Box
                    component="code"
                    sx={{ p: 1.5, borderRadius: 1, bgcolor: '#f5f7f6', overflowWrap: 'anywhere' }}
                  >
                    {apiBaseUrl}/health
                  </Box>
                  {health && (
                    <Alert severity={apiHealthy ? 'success' : 'error'}>
                      API returned {health.status}
                      {health.service ? ` from ${health.service}` : ''}.
                    </Alert>
                  )}
                  {(health?.details ?? health?.info) && (
                    <Stack direction="row" spacing={1}>
                      {Object.entries(health.details ?? health.info ?? {}).map(
                        ([name, dependency]) => (
                          <Chip
                            key={name}
                            size="small"
                            label={`${name}: ${dependency.status}`}
                            color={dependency.status === 'up' ? 'success' : 'error'}
                          />
                        ),
                      )}
                    </Stack>
                  )}
                  {error && <Alert severity="error">{error}</Alert>}
                  <Box>
                    <Button variant="contained" onClick={() => void checkApi()} disabled={loading}>
                      Check connection
                    </Button>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
            <Card variant="outlined" sx={{ borderRadius: 3, boxShadow: '0 12px 40px #163c2b0a' }}>
              <CardContent sx={{ p: 3 }}>
                <Stack spacing={2}>
                  <Typography variant="h6" sx={{ fontWeight: 650 }}>
                    JWT request context
                  </Typography>
                  {authDemoEnabled ? (
                    <>
                      <Typography variant="body2" color="text.secondary">
                        Create a local-only demo token, then call a protected API route and inspect
                        the identity injected into the request context.
                      </Typography>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        <Button
                          variant="contained"
                          onClick={() => void createDemoToken()}
                          disabled={authLoading}
                        >
                          Create demo JWT
                        </Button>
                        <Button
                          variant="outlined"
                          onClick={() => void readRequestContext()}
                          disabled={authLoading || !accessToken}
                        >
                          Read protected context
                        </Button>
                      </Stack>
                      {accessToken && (
                        <Alert severity="info">Demo JWT created and held in memory.</Alert>
                      )}
                      {requestContext && (
                        <Alert severity="success">
                          Request context: {requestContext.email} ({requestContext.role}, sub{' '}
                          {requestContext.sub})
                        </Alert>
                      )}
                      {authError && <Alert severity="error">{authError}</Alert>}
                    </>
                  ) : (
                    <Alert severity="info">
                      Demo authentication is disabled in this build. Enable it only for local
                      development.
                    </Alert>
                  )}
                </Stack>
              </CardContent>
            </Card>
            <Typography variant="caption" color="text.secondary">
              Environment values are supplied through dotenv. No payment workflow is included.
            </Typography>
          </Stack>
        </Container>
      </Box>
    </ThemeProvider>
  );
}

export default App;
