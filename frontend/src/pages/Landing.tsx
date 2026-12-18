import { Link, useNavigate } from 'react-router-dom';
import { Armchair, MailOpen, QrCode } from 'lucide-react';
import { api, getSession, setSession } from '../api';
import { Logo } from '../components/AppShell';
import { Button } from '../components/ui';
import { useAction, useLoad } from '../lib';

const STEPS = [
  { icon: QrCode, title: 'Share one QR code', text: 'Send it on WhatsApp or print it on the card. There is no app to install and no login for guests.' },
  { icon: MailOpen, title: 'Families reply on their phone', text: 'One short form for the whole family: who is coming, how they will travel, and what they need.' },
  { icon: Armchair, title: 'Everyone gets a seat', text: 'Press one button. Families sit together, seniors get warm seats, and wheelchair users get the right chair.' },
];

export default function Landing() {
  const navigate = useNavigate();
  const { busy, run } = useAction();
  const session = getSession();
  const { data: demoIsOn } = useLoad(api.demoIsOn, []);
  const tryDemo = () => run('demo', async () => {
    const demo = await api.demo();
    setSession(demo);
    navigate(`/app/weddings/${demo.weddingId}`);
  });

  return (
    <div className="min-h-dvh">
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <Link to={session ? '/app' : '/login'} className="rounded-xl px-4 py-2.5 text-base font-medium hover:bg-[#E9F0E6]">{session ? 'My weddings' : 'Sign in'}</Link>
      </header>

      <section className="relative isolate overflow-hidden">
        <img src="/assets/hero-courtyard.webp" alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-[#F8F5ED] via-[#F8F5ED]/90 to-[#F8F5ED]/30 sm:to-transparent" />
        <img src="/assets/marigold-garland.webp" alt="" className="sway absolute -top-3 right-6 hidden w-20 lg:block" />
        <div className="rise mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
          <div className="max-w-xl">
            <h1 className="text-5xl font-semibold sm:text-6xl">Every seat has a story.</h1>
            <p className="mt-5 text-xl leading-relaxed text-[#36463D]">Invite your guests with one QR code, see who is coming, and give everyone the right seat.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" onClick={() => navigate(session ? '/app' : '/login?new=1')}>Plan my wedding</Button>
              {demoIsOn && <Button size="lg" variant="secondary" busy={busy === 'demo'} onClick={tryDemo}>{busy === 'demo' ? 'Getting it ready…' : 'Try it with a sample wedding'}</Button>}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="text-4xl font-semibold">How it works</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="border-t-2 border-[#C6A66A] pt-5">
              <Icon className="h-7 w-7 text-[#193B2D]" aria-hidden />
              <h3 className="mt-3 text-2xl font-semibold">{title}</h3>
              <p className="mt-2 text-base leading-relaxed text-[#4D5A52]">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
