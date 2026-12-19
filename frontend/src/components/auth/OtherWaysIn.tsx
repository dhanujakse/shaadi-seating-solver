/** Under the sign-in form: the way in for couples, and for people who only want to look around. */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, setSession } from '../../api';
import { messageOf, useLoad } from '../../lib';

const LINK = 'cursor-pointer font-semibold text-[#193B2D] hover:underline disabled:opacity-60';

export default function OtherWaysIn() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: demoIsOn } = useLoad(api.demoIsOn, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function openSample() {
    setBusy(true);
    setError('');
    try {
      const s = await api.demo();
      setSession(s);
      navigate(`/app/weddings/${s.weddingId}`, { replace: true });
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-3">
      {params.has('expired') && <p role="status" className="font-semibold text-[#674A12]">Please sign in again to continue.</p>}
      <p>Getting married? <Link to="/login" className={LINK}>Use the login from your organizer</Link></p>
      {demoIsOn && <p>Just looking? <button type="button" disabled={busy} onClick={openSample} className={LINK}>{busy ? 'Opening the sample…' : 'Open a sample wedding'}</button></p>}
      {error && <p role="alert" className="text-[#7D2E28]">{error}</p>}
    </div>
  );
}
