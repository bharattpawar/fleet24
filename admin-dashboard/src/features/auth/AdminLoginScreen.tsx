import React, { useEffect, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAdminAuth } from './AdminAuthContext';
import { ADMIN_ENV } from '@/config/env';
import { FormError } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';

export const AdminLoginScreen: React.FC = () => {
  const { isAuthenticated, isAdmin, requestOtp, verifyOtp, loginWithGoogle, isLoading } = useAdminAuth();
  const navigate = useNavigate();

  const [phone, setPhone] = useState('+91');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  if (isAuthenticated && isAdmin) {
    return <Navigate to="/overview" replace />;
  }

  if (isAuthenticated && !isAdmin) {
    return <Navigate to="/access-denied" replace />;
  }

  const handleGoogleSuccess = async (credentialResponse: any) => {
    setError(null);
    if (!credentialResponse?.credential) {
      setError('Google did not finish the sign-in. Try again.');
      return;
    }
    try {
      await loginWithGoogle(credentialResponse.credential);
      navigate('/overview');
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Google sign-in did not work.');
    }
  };

  const sendCode = async () => {
    setError(null);
    try {
      const res = await requestOtp(phone.trim());
      setStep('otp');
      setCooldown(res.cooldownSeconds);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'The code was not sent.');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await verifyOtp(phone.trim(), otp.trim());
      navigate('/overview');
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'This code is wrong or too old.');
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[#F3F7EE] p-4 text-[#17211B]">
      <div className="w-full max-w-sm space-y-5 rounded-xl border border-[#E0E9E2] bg-white p-6 shadow-sm">
        <div className="text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-[#D9F078] text-lg font-bold text-[#193B2C]" aria-hidden="true">F</span>
          <h1 className="mt-3 text-xl font-bold">Fleet24 admin</h1>
          <p className="text-sm text-[#5F6E66]">Sign in with an admin account.</p>
        </div>

        <FormError>{error}</FormError>

        {ADMIN_ENV.isGoogleSignInEnabled && step === 'phone' && <>
          <div className="flex w-full justify-center">
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => setError('Google sign-in was cancelled or did not work.')}
              useOneTap
              theme="outline"
              size="large"
              shape="pill"
              text="continue_with"
              width="100%"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-[#5F6E66]">
            <span className="h-px flex-1 bg-[#E0E9E2]" />or use your phone<span className="h-px flex-1 bg-[#E0E9E2]" />
          </div>
        </>}

        {step === 'phone' ? (
          <form key="phone" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
            <FormRow label="Mobile number" hint="The number of your admin account.">
              <input type="tel" autoComplete="tel" inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98xxxxxxxx" className="admin-control w-full" />
            </FormRow>
            <button type="submit" disabled={isLoading} className="admin-primary w-full">{isLoading ? 'Sending…' : 'Send code'}</button>
          </form>
        ) : (
          <form key="code" className="space-y-4" onSubmit={handleVerifyOtp}>
            <FormRow label="6-digit code" hint={`Sent to ${phone}`}>
              <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value)} className="admin-control w-full tracking-widest" />
            </FormRow>
            <button type="submit" disabled={isLoading || otp.length < 6} className="admin-primary w-full">{isLoading ? 'Checking…' : 'Sign in'}</button>
            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" className="admin-control" onClick={() => { setStep('phone'); setOtp(''); setError(null); }}>Change number</button>
              <button type="button" className="admin-control" disabled={isLoading || cooldown > 0} onClick={() => void sendCode()}>{cooldown > 0 ? `Send again in ${cooldown}s` : 'Send again'}</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
};
