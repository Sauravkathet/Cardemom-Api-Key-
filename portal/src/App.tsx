import { useEffect, useState } from "react";
import { apiRequest, type SessionUser } from "./lib/api";
import { LandingPage } from "./pages/LandingPage";
import { AuthPage } from "./pages/AuthPage";
import { DeveloperPortal } from "./pages/DeveloperPortal";
import { AdminPortal } from "./pages/AdminPortal";

export function App() {
  const [route, setRoute] = useState<string>(() => window.location.pathname || "/");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);

  const navigate = (nextRoute: string) => {
    window.history.pushState({}, "", nextRoute);
    setRoute(nextRoute);
  };

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || "/");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    apiRequest<SessionUser>("/portal/api/me")
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  async function handleLogout() {
    await fetch("/portal/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    localStorage.removeItem("cm_portal_token");
    setUser(null);
    navigate("/");
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Loading Cardamom Market API Platform...
      </div>
    );
  }

  if (route === "/login" || route === "/register") {
    if (user) {
      return (
        <DeveloperPortal
          user={user}
          onUserUpdated={setUser}
          onLogout={handleLogout}
          onNavigate={navigate}
        />
      );
    }
    return (
      <AuthPage
        initialMode={route === "/register" ? "register" : "login"}
        onSuccess={(u) => {
          setUser(u);
          navigate(u.role === "admin" ? "/admin" : "/developer");
        }}
        onNavigate={navigate}
      />
    );
  }

  if (route.startsWith("/admin")) {
    if (!user) {
      return (
        <AuthPage
          initialMode="login"
          onSuccess={(u) => {
            setUser(u);
            navigate(u.role === "admin" ? "/admin" : "/developer");
          }}
          onNavigate={navigate}
        />
      );
    }
    return <AdminPortal user={user} onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route.startsWith("/developer")) {
    if (!user) {
      return (
        <AuthPage
          initialMode="login"
          onSuccess={(u) => {
            setUser(u);
            navigate("/developer");
          }}
          onNavigate={navigate}
        />
      );
    }
    return (
      <DeveloperPortal
        user={user}
        onUserUpdated={setUser}
        onLogout={handleLogout}
        onNavigate={navigate}
      />
    );
  }

  return <LandingPage onNavigate={navigate} userRole={user?.role ?? null} />;
}
