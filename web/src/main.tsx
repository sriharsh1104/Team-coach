import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { DateTimeFormatProvider } from './datetime/DateTimeFormatContext';
import { ThemeProvider } from './theme/ThemeContext';
import App from './App';
import './styles.css';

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
