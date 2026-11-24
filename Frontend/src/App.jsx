import React from 'react';
import { Routes, Route } from 'react-router-dom';
import PublicLayout from './layouts/PublicLayout';
import LandingPage from './pages/public/LandingPage';
import Login from './pages/public/Login';

export default function App() {
  return (
    <Routes>
      {/* Public Marketing & Guest Routes */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<Login />} />
      </Route>

      {/* Catch-all redirect to landing page */}
      <Route path="*" element={<LandingPage />} />
    </Routes>
  );
}
