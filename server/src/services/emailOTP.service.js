import nodemailer from 'nodemailer';

export const sendResetTokenEmail = async (email, otp) => {
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.mailtrap.io',
    port: process.env.EMAIL_PORT || 2525,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

  const mailOptions = {
    from: '"NullPointer Support" <support@nullpointer.guc.edu.eg>',
    to: email,
    subject: 'Password Reset OTP - NullPointer',
    text: `Your One-Time Password (OTP) for password reset is: ${otp}. It is valid for 10 minutes.`,
    html: `<p>Your One-Time Password (OTP) for password reset is: <b>${otp}</b></p><p>It is valid for 10 minutes.</p>`,
  };

  await transporter.sendMail(mailOptions);
};