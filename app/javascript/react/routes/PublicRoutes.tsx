import { LoginPage } from "../components/pages/LoginPage";
import { TwoFactorLoginPage } from "../components/pages/TwoFactorLoginPage";
import { SignUpPage } from "../components/pages/SignUpPage";
import { ForgotPasswordPage } from "../components/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "../components/pages/ResetPasswordPage";
import { JoinLinkPage } from "../components/pages/JoinLinkPage";
import { InvitationPage } from "../components/pages/InvitationPage";

export default [
  { path: "/login", element: <LoginPage /> },
  { path: "/login/two-factor", element: <TwoFactorLoginPage /> },
  { path: "/signup", element: <SignUpPage /> },
  { path: "/passwords/new", element: <ForgotPasswordPage /> },
  { path: "/passwords/:token/edit", element: <ResetPasswordPage /> },
  { path: "/join/:token", element: <JoinLinkPage /> },
  { path: "/invitations/:token", element: <InvitationPage /> },
];
