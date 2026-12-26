import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { hashApiKey, isValidApiKeyFormat } from '../utils/apiKey';

/**
 * API Key authentication for n8n integrations (x-api-key header).
 * Keys are stored only as SHA-256 hashes; lookup is by hash of the
 * presented key. Legacy plaintext rows are accepted once and upgraded
 * to the hashed form on first successful use, so existing keys keep
 * working. Attempts are rate-limited by apiKeyLimiter (routes/v1).
 * Identity always comes from the key, never from body/query values.
 */
export async function apiKeyAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const apiKey = req.headers['x-api-key'];

  if (!isValidApiKeyFormat(apiKey)) {
    res.status(401).json({
      success: false,
      message: 'API key is required. Include x-api-key header in your request.',
      code: 'API_KEY_REQUIRED',
    });
    return;
  }

  try {
    const hashed = hashApiKey(apiKey);
    let user = await prisma.user.findUnique({
      where: { apiKey: hashed },
      select: { id: true, username: true, email: true },
    });

    if (!user) {
      // Legacy row: plaintext key stored before hashing was introduced.
      const legacy = await prisma.user.findUnique({
        where: { apiKey },
        select: { id: true, username: true, email: true },
      });
      if (legacy) {
        user = legacy;
        await prisma.user.update({
          where: { id: legacy.id },
          data: { apiKey: hashed },
          select: { id: true },
        });
      }
    }

    if (!user) {
      res.status(401).json({
        success: false,
        message: 'Invalid API key.',
        code: 'INVALID_API_KEY',
      });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
