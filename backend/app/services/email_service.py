import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email.mime.text import MIMEText
from email import encoders
from datetime import date
from app.config import settings
from app.services.excel_service import local_sheet_path


def _smtp_connection():
    context = ssl.create_default_context()
    server = smtplib.SMTP(settings.MAIL_SERVER, settings.MAIL_PORT)
    server.ehlo()
    if settings.MAIL_TLS:
        server.starttls(context=context)
        server.ehlo()
    server.login(settings.MAIL_USERNAME, settings.MAIL_PASSWORD)
    return server


def send_invite_email(
    to_email: str,
    name: str,
    role_label: str,
    temp_password: str,
    accept_url: str,
    decline_url: str,
) -> bool:
    if not settings.MAIL_USERNAME or not settings.MAIL_PASSWORD:
        print(f"Invite email skipped (no SMTP config) — credentials for {to_email}: {temp_password}")
        return False

    subject = f"You have been invited to join Cine Ledger as {role_label}"
    login_url = (settings.FRONTEND_URL or "https://cineledger.duckdns.org").rstrip("/") + "/"
    body = f"""
<html>
<body style="margin:0;padding:0;background:#f6f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fa;padding:40px 0">
  <tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d0d7de;border-radius:6px;overflow:hidden">

      <!-- Header -->
      <tr>
        <td style="padding:24px 32px;border-bottom:1px solid #d0d7de;text-align:center">
          <span style="display:inline-flex;align-items:center;gap:8px;font-size:18px;font-weight:700;color:#0052CC">
            &#9724; Cine Ledger
          </span>
        </td>
      </tr>

      <!-- Body -->
      <tr>
        <td style="padding:32px">

          <p style="margin:0 0 8px;font-size:16px;font-weight:600;color:#1f2328">
            You&rsquo;ve been invited to join Cine Ledger
          </p>
          <p style="margin:0 0 24px;font-size:14px;color:#656d76">
            Hi <strong>{name}</strong>, an administrator has invited you to collaborate on
            <strong>Cine Ledger</strong> as <strong>{role_label}</strong>.
          </p>

          <!-- Credentials box -->
          <table width="100%" cellpadding="0" cellspacing="0"
            style="background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;margin-bottom:24px">
            <tr>
              <td style="padding:16px">
                <p style="margin:0 0 12px;font-size:11px;font-weight:600;color:#656d76;text-transform:uppercase;letter-spacing:.08em">
                  Your login credentials
                </p>
                <table cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="font-size:13px;color:#656d76;padding-right:12px;padding-bottom:6px">Email</td>
                    <td style="font-size:13px;color:#1f2328;font-weight:500;padding-bottom:6px">{to_email}</td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#656d76;padding-right:12px">Temp password</td>
                    <td style="font-size:13px;color:#1f2328;font-weight:500;font-family:ui-monospace,SFMono-Regular,monospace;background:#eaf0fb;padding:2px 6px;border-radius:4px">{temp_password}</td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <p style="margin:0 0 20px;font-size:13px;color:#656d76">
            For security, please change your password immediately after your first login.
          </p>

          <!-- Login link -->
          <table width="100%" cellpadding="0" cellspacing="0"
            style="background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;margin-bottom:24px">
            <tr>
              <td style="padding:16px">
                <p style="margin:0 0 6px;font-size:11px;font-weight:600;color:#656d76;text-transform:uppercase;letter-spacing:.08em">
                  Log in through this link
                </p>
                <a href="{login_url}" style="font-size:14px;color:#0052CC;font-weight:600;text-decoration:none;word-break:break-all">
                  {login_url}
                </a>
                <p style="margin:8px 0 0;font-size:12px;color:#656d76">
                  Open the link above and sign in with the credentials shown above.
                </p>
              </td>
            </tr>
          </table>

          <!-- CTA button -->
          <table cellpadding="0" cellspacing="0" style="margin-bottom:24px">
            <tr>
              <td style="background:#2563EB;border-radius:6px">
                <a href="{accept_url}"
                  style="display:inline-block;padding:10px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px">
                  Accept invitation &rarr;
                </a>
              </td>
            </tr>
          </table>

          <hr style="border:none;border-top:1px solid #d0d7de;margin:0 0 20px">

          <p style="margin:0;font-size:12px;color:#656d76">
            Not interested?
            <a href="{decline_url}" style="color:#cf222e;text-decoration:none;font-weight:500">Decline this invitation</a>
            and your account will be removed.
          </p>

        </td>
      </tr>

      <!-- Footer -->
      <tr>
        <td style="padding:16px 32px;border-top:1px solid #d0d7de;background:#f6f8fa;text-align:center">
          <p style="margin:0;font-size:11px;color:#8c959f">
            This invitation was sent by Cine Ledger &middot; If you weren&rsquo;t expecting this, you can safely ignore it.
          </p>
        </td>
      </tr>

    </table>
  </td></tr>
</table>
</body></html>
"""
    try:
        with _smtp_connection() as server:
            msg = MIMEMultipart()
            msg["From"] = f"{settings.MAIL_FROM_NAME} <{settings.MAIL_FROM}>"
            msg["To"] = to_email
            msg["Subject"] = subject
            msg.attach(MIMEText(body, "html"))
            server.sendmail(settings.MAIL_FROM, to_email, msg.as_string())
            print(f"Invite email sent to {to_email}")
            return True
    except Exception as e:
        print(f"Invite email failed to {to_email}: {e}")
        return False


def send_password_reset_email(to_email: str, name: str, reset_link: str) -> bool:
    if not settings.MAIL_USERNAME or not settings.MAIL_PASSWORD:
        print(f"Password reset email skipped (no SMTP config) — reset link for {to_email}: {reset_link}")
        return False

    subject = "Reset your Cine Ledger password"
    body = f"""
<html>
<body style="margin:0;padding:0;background:#f6f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fa;padding:40px 0">
  <tr><td align="center">
    <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d0d7de;border-radius:6px;overflow:hidden">
      <tr>
        <td style="padding:24px 32px;border-bottom:1px solid #d0d7de;text-align:center">
          <span style="font-size:18px;font-weight:700;color:#0052CC">&#9724; Cine Ledger</span>
        </td>
      </tr>
      <tr>
        <td style="padding:32px">
          <p style="margin:0 0 8px;font-size:16px;font-weight:600;color:#1f2328">Reset your password</p>
          <p style="margin:0 0 24px;font-size:14px;color:#656d76">
            Hi <strong>{name}</strong>, we received a request to reset your Cine Ledger password.
            Click the button below to choose a new password. This link expires in <strong>1 hour</strong>.
          </p>
          <table cellpadding="0" cellspacing="0" style="margin-bottom:24px">
            <tr>
              <td style="background:#2563EB;border-radius:6px">
                <a href="{reset_link}"
                  style="display:inline-block;padding:10px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px">
                  Reset password &rarr;
                </a>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 16px;font-size:13px;color:#656d76">
            Or copy this link into your browser:
          </p>
          <p style="margin:0 0 24px;font-size:12px;color:#0052CC;word-break:break-all">{reset_link}</p>
          <hr style="border:none;border-top:1px solid #d0d7de;margin:0 0 20px">
          <p style="margin:0;font-size:12px;color:#656d76">
            If you didn&rsquo;t request a password reset, you can safely ignore this email.
            Your password will not change.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px;border-top:1px solid #d0d7de;background:#f6f8fa;text-align:center">
          <p style="margin:0;font-size:11px;color:#8c959f">Cine Ledger &middot; Production Finance Operating System</p>
        </td>
      </tr>
    </table>
  </td></tr>
</table>
</body></html>
"""
    try:
        with _smtp_connection() as server:
            msg = MIMEMultipart()
            msg["From"] = f"{settings.MAIL_FROM_NAME} <{settings.MAIL_FROM}>"
            msg["To"] = to_email
            msg["Subject"] = subject
            msg.attach(MIMEText(body, "html"))
            server.sendmail(settings.MAIL_FROM, to_email, msg.as_string())
            print(f"Password reset email sent to {to_email}")
            return True
    except Exception as e:
        print(f"Password reset email failed to {to_email}: {e}")
        return False


def send_daily_excel_email(
    to_emails: list[str],
    project_id: str,
    project_name: str,
    project_code: str,
    sheet_date: date,
    entry_count: int,
    total_amount: float,
    pending_count: int,
) -> bool:
    if not to_emails:
        return False
    if not settings.MAIL_USERNAME or not settings.MAIL_PASSWORD:
        print("Email skipped: MAIL_USERNAME/MAIL_PASSWORD not configured in .env")
        return False

    date_str = sheet_date.strftime("%Y-%m-%d")
    path = local_sheet_path(project_id, date_str)
    if not path.exists():
        print(f"Email skipped: sheet file not found at {path}")
        return False

    xlsx_bytes = path.read_bytes()
    display_date = sheet_date.strftime("%d-%m-%Y")
    subject = f"[{project_code}] Daily Expense Sheet — {display_date}"
    body = f"""
<html><body style="font-family:sans-serif;color:#1A2B4A">
<p>Dear Team,</p>
<p>Please find attached the daily expense sheet for <strong>{project_name}</strong> ({project_code}) — {display_date}.</p>
<table style="border-collapse:collapse;margin:12px 0">
  <tr style="background:#f1f5f9">
    <td style="padding:6px 16px;font-weight:600">Total Entries</td>
    <td style="padding:6px 16px">{entry_count}</td>
  </tr>
  <tr>
    <td style="padding:6px 16px;font-weight:600">Total Amount</td>
    <td style="padding:6px 16px">₹{total_amount:,.2f}</td>
  </tr>
  <tr style="background:#f1f5f9">
    <td style="padding:6px 16px;font-weight:600">Pending Review</td>
    <td style="padding:6px 16px">{pending_count}</td>
  </tr>
</table>
<p style="margin-top:16px;color:#64748b;font-size:12px">
  This email was sent automatically by <strong>Cine Ledger</strong> · Sri Venkateswara Creations Pvt Ltd
</p>
</body></html>
"""
    attachment = MIMEBase("application", "vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    attachment.set_payload(xlsx_bytes)
    encoders.encode_base64(attachment)
    filename = f"{project_code}_{display_date}.xlsx"
    attachment.add_header("Content-Disposition", f'attachment; filename="{filename}"')

    try:
        with _smtp_connection() as server:

            sent, failed = 0, 0
            for to_email in to_emails:
                msg = MIMEMultipart()
                msg["From"] = f"{settings.MAIL_FROM_NAME} <{settings.MAIL_FROM}>"
                msg["To"] = to_email
                msg["Subject"] = subject
                msg.attach(MIMEText(body, "html"))
                msg.attach(attachment)
                try:
                    server.sendmail(settings.MAIL_FROM, to_email, msg.as_string())
                    sent += 1
                    print(f"Email sent to {to_email}")
                except Exception as e:
                    failed += 1
                    print(f"Email failed to {to_email}: {e}")

        print(f"Email job complete: {sent} sent, {failed} failed")
        return sent > 0
    except Exception as e:
        print(f"SMTP connection failed: {e}")
        return False
