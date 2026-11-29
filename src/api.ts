import axios, { type AxiosRequestConfig } from 'axios';

const client = axios.create({ baseURL: '/api', timeout: 15000 });
let csrfToken = '';

export function setCsrfToken(token: string) {
  csrfToken = token;
}

client.interceptors.request.use((config) => {
  const method = config.method?.toLowerCase() ?? 'get';
  if (csrfToken && !['get', 'head', 'options'].includes(method)) {
    config.headers.set('X-CSRF-Token', csrfToken);
  }
  return config;
});

type ApiOptions = Pick<AxiosRequestConfig, 'method' | 'signal'> & { body?: unknown };

export async function api<T = any>(url: string, options: ApiOptions = {}): Promise<T> {
  try {
    const response = await client.request<T>({
      url,
      method: options.method ?? 'GET',
      data: options.body,
      signal: options.signal,
    });
    return response.data;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (axios.isAxiosError<{ error?: string }>(error)) {
      const message = error.response?.data?.error;
      throw new Error(message ?? (error.response
        ? 'No fue posible completar la operación.'
        : 'No se pudo conectar con la API de Nexo. Intenta nuevamente.'));
    }
    throw error;
  }
}
