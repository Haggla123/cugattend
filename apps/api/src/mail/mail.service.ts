import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface MailDeliveryResult {
  delivered: boolean;
  driver: 'smtp' | 'unconfigured';
  reason?: string;
  previewUrl?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null = null;
  private readonly configured: boolean;
  private readonly fromAddress: string;
  private readonly isProduction: boolean;
  private readonly appUrl: string;

  constructor(private readonly config: ConfigService) {
    this.isProduction = this.config.get<string>('env') === 'production';
    this.appUrl = (this.config.get<string>('appUrl') ?? 'http://localhost:3000').replace(/\/+$/, '');
    this.fromAddress = this.config.get<string>('mail.from') ?? 'no-reply@cug.edu.gh';

    const host = this.config.get<string>('mail.host');
    const port = this.config.get<number>('mail.port') ?? 587;
    const secure = this.config.get<boolean>('mail.secure') ?? false;
    const user = this.config.get<string>('mail.user');
    const pass = this.config.get<string>('mail.pass');

    if (host) {
      this.configured = true;
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user ? { user, pass } : undefined,
      });
    } else {
      this.configured = false;
    }
  }

  getStatus() {
    return {
      configured: this.configured,
      driver: this.configured ? ('smtp' as const) : ('unconfigured' as const),
      from: this.configured ? this.fromAddress : null,
      mode: this.configured ? ('live' as const) : ('manual_share_only' as const),
    };
  }

  buildActivationUrl(rawToken: string): string {
    return `${this.appUrl}/activate-account?token=${encodeURIComponent(rawToken)}`;
  }

  buildPasswordResetUrl(rawToken: string): string {
    return `${this.appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
  }

  async sendStaffInvitation(params: {
    to: string;
    fullName: string;
    roleName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<MailDeliveryResult> {
    const activationUrl = this.buildActivationUrl(params.rawToken);
    const subject = 'CUG Attend — Activate Your Institutional Staff Account';
    const text = [
      `Dear ${params.fullName},`,
      '',
      `The Catholic University of Ghana ICT Directorate has provisioned your CUG Attend staff account (${params.roleName}).`,
      '',
      `Activate your account and set your password using this single-use link:`,
      activationUrl,
      '',
      `This invitation expires on ${params.expiresAt.toUTCString()}.`,
      'If you did not expect this invitation, please contact the CUG ICT Directorate.',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0F172A; max-width: 560px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
        <div style="background: #0F274A; color: #FFFFFF; padding: 20px 24px; border-bottom: 3px solid #B6191A;">
          <h2 style="margin: 0; font-size: 18px;">CUG Attend · Staff Account Activation</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #CBD5E1;">Catholic University of Ghana · ICT Directorate</p>
        </div>
        <div style="padding: 24px; font-size: 14px; line-height: 1.6;">
          <p>Dear ${this.escapeHtml(params.fullName)},</p>
          <p>An institutional staff account has been provisioned for you with the role <strong>${this.escapeHtml(params.roleName)}</strong>.</p>
          <p>Click the button below to set your password and activate your account:</p>
          <p style="margin: 24px 0;">
            <a href="${activationUrl}" style="display: inline-block; background: #0F274A; color: #FFFFFF; text-decoration: none; padding: 12px 20px; border-radius: 6px; font-weight: 600;">Activate Staff Account</a>
          </p>
          <p style="font-size: 12px; color: #475569;">Or copy this link into your browser:<br /><code>${this.escapeHtml(activationUrl)}</code></p>
          <p style="font-size: 12px; color: #64748B;">This single-use link expires at ${this.escapeHtml(params.expiresAt.toUTCString())}.</p>
        </div>
      </div>
    `;

    return this.deliver({
      to: params.to,
      subject,
      text,
      html,
      previewUrl: activationUrl,
      kind: 'staff-invitation',
    });
  }

  async sendPasswordReset(params: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<MailDeliveryResult> {
    const resetUrl = this.buildPasswordResetUrl(params.rawToken);
    const subject = 'CUG Attend — Password Reset Request';
    const text = [
      `Dear ${params.fullName},`,
      '',
      'A password reset was requested for your CUG Attend staff account.',
      '',
      `Reset your password using this single-use link:`,
      resetUrl,
      '',
      `This link expires at ${params.expiresAt.toUTCString()}.`,
      'If you did not request a password reset, please notify the CUG ICT Directorate immediately.',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0F172A; max-width: 560px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
        <div style="background: #0F274A; color: #FFFFFF; padding: 20px 24px; border-bottom: 3px solid #B6191A;">
          <h2 style="margin: 0; font-size: 18px;">CUG Attend · Password Reset</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #CBD5E1;">Catholic University of Ghana · ICT Directorate</p>
        </div>
        <div style="padding: 24px; font-size: 14px; line-height: 1.6;">
          <p>Dear ${this.escapeHtml(params.fullName)},</p>
          <p>Use the single-use link below to set a new password for your staff account. Existing sessions will be signed out.</p>
          <p style="margin: 24px 0;">
            <a href="${resetUrl}" style="display: inline-block; background: #B6191A; color: #FFFFFF; text-decoration: none; padding: 12px 20px; border-radius: 6px; font-weight: 600;">Reset Password</a>
          </p>
          <p style="font-size: 12px; color: #475569;">Link: <code>${this.escapeHtml(resetUrl)}</code></p>
          <p style="font-size: 12px; color: #64748B;">Expires at ${this.escapeHtml(params.expiresAt.toUTCString())}.</p>
        </div>
      </div>
    `;

    return this.deliver({
      to: params.to,
      subject,
      text,
      html,
      previewUrl: resetUrl,
      kind: 'password-reset',
    });
  }

  async sendPasswordChangedNotice(params: {
    to: string;
    fullName: string;
  }): Promise<MailDeliveryResult> {
    const subject = 'CUG Attend — Your Password Was Changed';
    const text = [
      `Dear ${params.fullName},`,
      '',
      'Your CUG Attend password was just changed and all existing sessions have been signed out.',
      'If you did not make this change, contact the CUG ICT Directorate immediately.',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0F172A; max-width: 560px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
        <div style="background: #0F274A; color: #FFFFFF; padding: 20px 24px; border-bottom: 3px solid #B6191A;">
          <h2 style="margin: 0; font-size: 18px;">CUG Attend · Security Notice</h2>
        </div>
        <div style="padding: 24px; font-size: 14px; line-height: 1.6;">
          <p>Dear ${this.escapeHtml(params.fullName)},</p>
          <p>Your CUG Attend password was updated. All active sessions have been revoked for security.</p>
          <p style="font-size: 12px; color: #64748B;">If you did not authorise this action, contact the ICT Directorate immediately.</p>
        </div>
      </div>
    `;

    return this.deliver({
      to: params.to,
      subject,
      text,
      html,
      kind: 'password-changed',
    });
  }

  private async deliver(params: {
    to: string;
    subject: string;
    text: string;
    html: string;
    previewUrl?: string;
    kind: string;
  }): Promise<MailDeliveryResult> {
    if (!this.transporter || !this.configured) {
      if (!this.isProduction && params.previewUrl) {
        this.logger.log(
          `[DEV-EMAIL-PREVIEW:${params.kind}] Email delivery not configured (SMTP_HOST unset). Recipient=${params.to} Link=${params.previewUrl}`,
        );
      } else {
        this.logger.warn(
          `[EMAIL-NOT-CONFIGURED:${params.kind}] Cannot send email to ${params.to}; SMTP_HOST is not configured.`,
        );
      }
      return {
        delivered: false,
        driver: 'unconfigured',
        reason: 'Email delivery is not configured (SMTP_HOST not set). Share link via an approved institutional channel.',
        previewUrl: !this.isProduction ? params.previewUrl : undefined,
      };
    }

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      return {
        delivered: true,
        driver: 'smtp',
      };
    } catch (err) {
      this.logger.error(`SMTP delivery failed for ${params.to}: ${(err as Error).message}`);
      return {
        delivered: false,
        driver: 'smtp',
        reason: `SMTP delivery failed: ${(err as Error).message}`,
        previewUrl: !this.isProduction ? params.previewUrl : undefined,
      };
    }
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
