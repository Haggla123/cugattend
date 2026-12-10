export function getApiBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL?.trim();
  return (url && url.length > 0 ? url : 'http://localhost:4000/api').replace(/\/+$/, '');
}

export function getSocketBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (url && url.length > 0) return url.replace(/\/+$/, '');
  return getApiBaseUrl().replace(/\/api$/, '');
}
