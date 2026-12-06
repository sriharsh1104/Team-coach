import { useNavigate } from 'react-router-dom';

/** Gear opens the Settings hub — same path as mobile header settings. */
export function AccountMenu() {
  const navigate = useNavigate();

  return (
    <div className="account-menu">
      <button
        type="button"
        className="account-menu-btn"
        aria-label="Settings"
        onClick={() => navigate('/settings')}
      >
        ⚙
      </button>
    </div>
  );
}
