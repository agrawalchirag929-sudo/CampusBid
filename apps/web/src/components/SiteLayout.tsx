import { Icon } from './MarketIcon';
import '../market.css';
import '../dashboard.css';
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';

type Theme = 'light' | 'dark';

function getInitialTheme(): Theme {
  let saved;
  try {
    saved = window.localStorage.getItem('campusbid-theme');
  } catch {
    saved = null;
  }
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function SiteLayout() {
  const { user, roles, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [logoutNotice, setLogoutNotice] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', theme === 'dark' ? '#191817' : '#fffaf2');
    try {
      window.localStorage.setItem('campusbid-theme', theme);
    } catch {
      /* Keep the choice in memory when storage is unavailable. */
    }
  }, [theme]);

  useEffect(() => {
    setLogoutNotice('');
  }, [location.pathname]);

  const handleLogout = async () => {
    setLogoutNotice('');
    try {
      await logout();
      navigate('/');
    } catch {
      setLogoutNotice(
        'You are signed out here, but the server could not confirm logout.',
      );
    }
  };

  const home = location.pathname === '/';
  const sell = !user || roles.includes('SELLER');
  const saved = '/?saved=1';
  const account = user ? '/me' : '/login';
  const params = new URLSearchParams(location.search);
  return (
    <div className="market">
      <header className="mast">
        <div className="wrap mastrow">
          <Link className="wordmark" to="/">
            CampusBid
          </Link>
          <span className="campus">
            <Icon name="pin" /> {user?.email.split('@')[1] ?? 'Campus'}
          </span>
          <form
            key={location.key}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              const q = String(
                new FormData(e.currentTarget).get('q') || '',
              ).trim();
              if (user) {
                const next = new URLSearchParams(
                  location.pathname === '/auctions' ? location.search : '',
                );
                if (q) next.set('q', q);
                else next.delete('q');
                navigate({ pathname: '/auctions', search: next.toString() });
              } else navigate(q ? '/?q=' + encodeURIComponent(q) : '/');
            }}
          >
            <button aria-label="Search">
              <Icon name="search" />
            </button>
            <input
              type="search"
              name="q"
              maxLength={100}
              defaultValue={params.get('q') || ''}
              placeholder="Search campus"
              aria-label="Search campus"
            />
          </form>
          <Link className="wide" to="/auctions">
            Browse
          </Link>
          <Link className="wide" aria-label="Saved auctions" to={saved}>
            <Icon name="heart" />
          </Link>
          <button
            className="mode"
            aria-label={
              theme === 'dark' ? 'Switch to day theme' : 'Switch to night theme'
            }
            title={theme === 'dark' ? 'Day theme' : 'Night theme'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <Link to={account}>{user ? 'Dashboard' : 'Sign in'}</Link>
          {user && (
            <button className="wide" onClick={() => void handleLogout()}>
              Sign out
            </button>
          )}
          {sell && (
            <Link className="wide action" to="/auctions/new">
              Sell
            </Link>
          )}
        </div>
      </header>
      {logoutNotice && <p role="alert">{logoutNotice}</p>}
      <main className={home ? 'store' : 'wrap py-8 flex-1'}>
        <Outlet />
      </main>
      <footer className="wrap foot">
        <Link to="/">CampusBid</Link>
        {user ? (
          <button onClick={() => void handleLogout()}>Sign out</button>
        ) : (
          <Link to="/signup">Join campus →</Link>
        )}
        {roles.includes('ADMIN') && <Link to="/me?view=Profile">Admin</Link>}
      </footer>
      <nav className="dock" aria-label="Main navigation">
        <Link to="/">
          <Icon name="home" />
          Home
        </Link>
        <Link to="/auctions">
          <Icon name="search" />
          Browse
        </Link>
        <Link to={saved}>
          <Icon name="heart" filled={home && params.has('saved')} />
          Saved
        </Link>
        {sell && (
          <Link to="/auctions/new">
            <Icon name="sell" />
            Sell
          </Link>
        )}
        <Link to={account}>
          <Icon name="account" />
          Account
        </Link>
      </nav>
    </div>
  );
}
