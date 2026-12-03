import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = path.resolve(__dirname, '../../database/.spoc_runtime_secret');

function loadTokenSecret() {
  const envSecret = process.env.SPOC_TOKEN_SECRET?.trim();
  if (envSecret) {
    if (envSecret.length < 16) {
      throw new Error('SPOC_TOKEN_SECRET must be at least 16 characters.');
    }
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production' || process.env.SPOC_REQUIRE_SECRET === '1') {
    throw new Error(
      'Fatal: SPOC_TOKEN_SECRET environment variable must be set when running in production mode.'
    );
  }
  // Generate and persist a high-entropy random secret per installation for local desktop starts
  // Never store a static fallback secret in source code.
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const TOKEN_SECRET = loadTokenSecret();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12h

export function hashPassword(plainText) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainText), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export async function hashPasswordAsync(plainText) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(String(plainText), salt, 64);
  return `${salt}:${Buffer.from(derived).toString('hex')}`;
}

export function verifyPassword(plainText, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(plainText), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export async function verifyPasswordAsync(plainText, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = Buffer.from(await scryptAsync(String(plainText), salt, 64));
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateTemporaryPassword() {
  return crypto.randomBytes(9).toString('base64url');
}

export function signToken(payload) {
  const body = {
    ...payload,
    jti: crypto.randomBytes(8).toString('hex'),
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
