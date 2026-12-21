import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import './hrShell.css';

/** Keeps a module's screens behind HR onboarding verification - an Admin always passes; everyone else needs hrStatus === 'verified'. */
export const HrVerifiedGate = ({ children }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  if (isAdmin || user?.hrStatus === 'verified') return children;

  return (
    <div className="hr-page">
      <div className="hr-soon">
        <ShieldAlert size={32} aria-hidden="true" />
        <h3>Complete HR onboarding first</h3>
        <p>You need to submit your details and be verified by an administrator before you can use this part of HR Management.</p>
        <Link to="/hr" className="btn btn-primary">Go to onboarding</Link>
      </div>
    </div>
  );
};

export default HrVerifiedGate;
