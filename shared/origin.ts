export function normalizeOrigin(value: string): string {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('PUBLIC_ORIGIN에는 경로 없이 http(s)://도메인[:포트]만 입력하세요.');
  }
  return url.origin;
}
