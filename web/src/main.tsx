import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { DateTimeFormatProvider } from './datetime/DateTimeFormatContext';
import { ThemeProvider } from './theme/ThemeContext';
import { initRipple } from './ui/ripple';
import App from './App';
import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-700.css';
import '@fontsource/outfit/latin-800.css';
import './styles.css';

initRipple();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <DateTimeFormatProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </DateTimeFormatProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
