// nexxo-fp: 5cab5150

import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    primary: { main: '#244d3c', contrastText: '#ffffff' },
    background: { default: '#f6f5ef', paper: '#ffffff' },
    text: { primary: '#1c3027', secondary: '#657167' },
    success: { main: '#31754c' },
    error: { main: '#b13d39' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif',
    button: { textTransform: 'none', fontWeight: 650, letterSpacing: 0 },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 10, minHeight: 44, paddingInline: 18, boxShadow: 'none' },
        contained: { '&:hover': { boxShadow: 'none' } },
      },
    },
    MuiTextField: { defaultProps: { fullWidth: true, size: 'small' } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 20 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { backgroundColor: '#fff', borderRadius: 10 },
        notchedOutline: { borderColor: '#d7ded5' },
      },
    },
  },
});
