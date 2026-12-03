const nodemailer = require("nodemailer");
const logger = require("./logger");

const sendEmail = async ({ to, subject, html, fromName }) => {
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port: parseInt(process.env.EMAIL_PORT) || 587,
    secure: parseInt(process.env.EMAIL_PORT) === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS ? process.env.EMAIL_PASS.replace(/\s+/g, "") : "",
    },
    // DNS fix for Render / cloud environments
    tls: {
      rejectUnauthorized: false,
    },
    dnsTimeout: 10000,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
  });

  logger.debug("Attempting email dispatch", {
    host: transporter.options.host,
    port: transporter.options.port,
    recipient: to,
  });

  const senderLabel = fromName || process.env.APP_NAME || "Veyora";
  const info = await transporter.sendMail({
    from: `"${senderLabel}" <${process.env.EMAIL_USER || "noreply@veyora.local"}>`,
    to,
    subject,
    html,
  });

  logger.info("Email dispatched successfully", {
    messageId: info.messageId,
    recipient: to,
  });

  return info;
};

module.exports = sendEmail;
