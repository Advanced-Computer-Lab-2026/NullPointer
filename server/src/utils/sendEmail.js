import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.ethereal.email',
  port: process.env.EMAIL_PORT || 587,
  auth: {
    user: process.env.EMAIL_USER || 'your_username',
    pass: process.env.EMAIL_PASS || 'your_password'
  }
});

export const sendEmail = async ({ to, subject, text }) => {
  try {
    await transporter.sendMail({
      from: `"University Scheduling System" <${process.env.EMAIL_FROM || 'no-reply@guc.edu.eg'}>`,
      to,
      subject,
      text
    });
  } catch (error) {
    console.error('Failed to send email:', error);
    // Depending on requirements, either throw or log the error
  }
};