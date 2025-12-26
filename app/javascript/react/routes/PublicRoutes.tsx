import { LoginPage } from "../components/pages/LoginPage";
import { SignUpPage } from "../components/pages/SignUpPage";
import { ForgotPasswordPage } from "../components/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "../components/pages/ResetPasswordPage";

export default [
  { path: "/login", element: <LoginPage /> },
  { path: "/users/new", element: <SignUpPage /> },
  { path: "/passwords/new", element: <ForgotPasswordPage /> },
  { path: "/passwords/:token/edit", element: <ResetPasswordPage /> },
];
