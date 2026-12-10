import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, resolve, sep } from 'node:path';

const SELFIE_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

@Injectable()
export class StorageService {
  private readonly s3: S3Client;

  constructor(private readonly config: ConfigService) {
    this.s3 = new S3Client({
      region: this.config.get<string>('storage.s3.region', 'us-east-1'),
      endpoint: this.config.get<string>('storage.s3.endpoint'),
      forcePathStyle: this.config.get<boolean>('storage.s3.forcePathStyle', true),
      credentials: {
        accessKeyId: this.config.get<string>('storage.s3.accessKey', 'cugattend_s3_key'),
        secretAccessKey: this.config.get<string>('storage.s3.secretKey', 'cugattend_s3_secret_2026'),
      },
    });
  }

  async putSelfie(sessionId: string, studentId: string, data: Buffer, mimeType: string) {
    const extension = SELFIE_MIME_EXTENSIONS[mimeType.toLowerCase()];
    const maxBytes = this.config.get<number>('storage.maxSelfieBytes', 5_242_880);
    if (!extension) throw new Error('Unsupported selfie image type');
    if (data.length === 0 || data.length > maxBytes) throw new Error('Selfie image size is invalid');

    const objectKey = `selfies/${randomUUID()}${extension}`;
    const driver = this.config.get<string>('storage.driver', 's3');
    if (driver === 'local') {
      const configuredDir = this.config.get<string>('storage.localDir', './storage/selfies');
      const directory = isAbsolute(configuredDir) ? configuredDir : resolve(process.cwd(), configuredDir);
      const filePath = join(directory, basename(objectKey));
      await mkdir(directory, { recursive: true });
      await writeFile(filePath, data, { flag: 'wx', mode: 0o600 });
    } else if (driver === 's3') {
      await this.s3.send(new PutObjectCommand({
        Bucket: this.config.get<string>('storage.s3.bucket', 'cugattend-selfies'),
        Key: objectKey,
        Body: data,
        ContentType: mimeType,
        Metadata: { sessionid: sessionId, studentid: studentId },
      }));
    } else {
      throw new Error(`Unsupported storage driver: ${driver}`);
    }

    return {
      objectKey,
      sizeBytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  }

  async getSelfie(objectKey: string): Promise<Buffer> {
    if (!objectKey.startsWith('selfies/') || objectKey.includes('..')) {
      throw new Error('Invalid selfie object key');
    }
    const driver = this.config.get<string>('storage.driver', 's3');
    if (driver === 'local') {
      const configuredDir = this.config.get<string>('storage.localDir', './storage/selfies');
      const directory = isAbsolute(configuredDir) ? configuredDir : resolve(process.cwd(), configuredDir);
      const filePath = resolve(directory, basename(objectKey));
      if (!filePath.startsWith(`${resolve(directory)}${sep}`)) throw new Error('Invalid selfie object key');
      return readFile(filePath);
    }
    if (driver !== 's3') throw new Error(`Unsupported storage driver: ${driver}`);

    const response = await this.s3.send(new GetObjectCommand({
      Bucket: this.config.get<string>('storage.s3.bucket', 'cugattend-selfies'),
      Key: objectKey,
    }));
    if (!response.Body) throw new Error('Selfie object has no content');
    return Buffer.from(await response.Body.transformToByteArray());
  }
}
