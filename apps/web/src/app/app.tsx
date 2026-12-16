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
type Health = { status: string; service: string };

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';

  const checkApi = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<Health>(`${apiBaseUrl}/health`, { timeout: 5000 });
      setHealth(response.data);
    } catch {
      setHealth(null);
      setError('Could not reach the API. Check that the backend is running.');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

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
                        label={health ? 'Connected' : 'Checking'}
                        color={health ? 'success' : 'default'}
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
                    <Alert severity="success">
                      API returned {health.status} from {health.service}.
                    </Alert>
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
