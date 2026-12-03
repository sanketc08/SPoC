export * from '../../shared/rules.js';

export function normalizeDbError(err) {
  const msg = String(err?.message || '');
  if (msg.includes('UNIQUE constraint failed: users.email')) {
    return { status: 400, message: 'Email already belongs to another user account.' };
  }
  if (msg.includes('UNIQUE constraint failed: clients.code')) {
    return { status: 400, message: 'Company code already exists.' };
  }
  if (msg.includes('UNIQUE constraint failed: projects.code')) {
    return { status: 400, message: 'Project code already exists.' };
  }
  if (msg.includes('FOREIGN KEY constraint failed')) {
    return { status: 400, message: 'Referenced record does not exist or cannot be removed.' };
  }
  if (msg.includes('CHECK constraint failed')) {
    return { status: 400, message: 'Submitted value violates field validation rules.' };
  }
  return null;
}

export function validateAttachmentBinary(ext, buffer) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return 'Empty or missing file binary is not allowed.';
  }
  if (ext === '.pdf') {
    if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      return 'File contents do not match PDF header signature.';
    }
  } else if (ext === '.png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!buffer.subarray(0, 8).equals(pngSig)) {
      return 'File contents do not match PNG image signature.';
    }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return 'File contents do not match JPEG image signature.';
    }
  } else if (ext === '.webp') {
    if (!buffer.subarray(0, 4).equals(Buffer.from('RIFF')) || !buffer.subarray(8, 12).equals(Buffer.from('WEBP'))) {
      return 'File contents do not match WebP image signature.';
    }
  } else if (ext === '.xlsx' || ext === '.docx') {
    const pkSig = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
    if (!buffer.subarray(0, 4).equals(pkSig)) {
      return `File contents do not match valid ${ext.toUpperCase()} archive signature.`;
    }
  } else if (ext === '.xls' || ext === '.doc') {
    const oleSig = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);
    if (!buffer.subarray(0, 4).equals(oleSig)) {
      return `File contents do not match valid ${ext.toUpperCase()} document signature.`;
    }
  } else if (ext === '.txt' || ext === '.csv') {
    if (buffer.subarray(0, 2).equals(Buffer.from('MZ')) || buffer.subarray(0, 4).equals(Buffer.from('\x7fELF'))) {
      return 'Executable binary disguised as text/csv is not allowed.';
    }
    if (buffer.includes(0x00)) {
      return 'Binary NUL bytes are not allowed in text/csv attachments.';
    }
  }
  return null;
}
