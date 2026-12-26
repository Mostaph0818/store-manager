import axios, { AxiosError } from 'axios';

// API base URL resolution (VITE_API_URL is baked in at build time):
// 1. VITE_API_URL if set at build time (trailing slash trimmed, /api appended if missing)
// 2. Netlify host -> same-origin '/api' (redirected to Netlify Functions)
// 3. Local dev host -> local backend on port 3000
// 4. Any other production host -> same-origin '/api'.
//    NEVER hardcode a guessed backend domain: store-manager-api.onrender.com
//    turned out NOT to be this app's backend (its /health 404s and it returns
//    a foreign {"detail":"Not Found"} body), which broke the deployed UI.
//    On Vercel, set VITE_API_URL to the real backend at build time, or add a
//    /api rewrite to it in vercel.json. On Netlify, '/api' hits the functions.

const resolveApiBaseUrl = (): string => {
  const configured = import.meta.env?.VITE_API_URL?.trim();
  if (configured) {
    const trimmed = configured.replace(/\/+$/, '');
    return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
  }
  const hostname = window.location.hostname;
  if (hostname.includes('netlify.app')) return '/api';
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'http://localhost:3000/api';
  }
  return '/api';
};

const API_BASE_URL = resolveApiBaseUrl();

export interface ApiError extends Error {
  status?: number;
  code?: string;
  isNetworkError?: boolean;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor: attach JWT token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle token expiration and formatted errors
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string; code?: string }>) => {
    const path = window.location.pathname;
    const isPublicPath =
      path === '/login' || path === '/register' || path.startsWith('/store/');
    if (error.response?.status === 401 && !isPublicPath) {
      // Clear token and redirect if unauthorized (never on the public storefront)
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    const isNetworkError = !error.response;
    const message = isNetworkError
      ? 'تعذر الاتصال بالخادم، تحقق من اتصالك بالإنترنت وحاول مجددًا بعد لحظات'
      : error.response?.data?.message || error.message || 'حدث خطأ غير متوقع';
    const apiError = new Error(message) as ApiError;
    apiError.status = error.response?.status;
    apiError.code = error.response?.data?.code;
    apiError.isNetworkError = isNetworkError;
    return Promise.reject(apiError);
  }
);

export default apiClient;
