export function parseMultipartBuffer(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) return null;
  const boundary = match[1] || match[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = [];

  let start = buffer.indexOf(boundaryBuf);
  while (start !== -1) {
    const headerStart = start + boundaryBuf.length + 2; // skip \r\n
    if (headerStart >= buffer.length) break;
    const next = buffer.indexOf(boundaryBuf, headerStart);
    if (next === -1) break;

    const part = buffer.subarray(headerStart, next - 2); // strip trailing \r\n
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const rawHeaders = part.subarray(0, headerEnd).toString('utf8');
      const body = part.subarray(headerEnd + 4);
      const disp = /content-disposition:\s*form-data;\s*([^\r\n]+)/i.exec(rawHeaders)?.[1] || '';
      const name = /name="([^"]+)"/i.exec(disp)?.[1];
      const fileName = /filename="([^"]*)"/i.exec(disp)?.[1];
      const mimeType = /content-type:\s*([^\r\n;]+)/i.exec(rawHeaders)?.[1]?.trim() || 'application/octet-stream';

      if (fileName !== undefined && fileName !== '') {
        files.push({ fieldName: name || 'file', fileName, mimeType, buffer: body });
      } else if (name) {
        fields[name] = body.toString('utf8');
      }
    }
    start = next;
  }

  return { fields, files };
}
