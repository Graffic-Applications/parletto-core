import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { organizationsService } from "../lib/services/organizations";

interface OrganizationOwnerRouteProps {
  children: React.ReactNode;
}

export const OrganizationOwnerRoute: React.FC<OrganizationOwnerRouteProps> = ({
  children,
}) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const checkOwnership = async () => {
      try {
        const orgId = organizationId
          ? parseInt(organizationId)
          : currentOrganization?.id;
        if (!orgId) {
          // Redirect to first available organization or onboarding
          navigate("/");
          return;
        }

        // Fetch organization to get user's role
        const response = await organizationsService.show(orgId);
        const userRole = response.organization.user_role;

        if (userRole !== "owner") {
          // User is not an owner, redirect to organization home
          navigate(`/organizations/${orgId}`);
          return;
        }

        setIsOwner(true);
      } catch (error) {
        console.error("Failed to check ownership:", error);
        // On error, try to redirect to organization home if we have an orgId
        const orgId = organizationId
          ? parseInt(organizationId)
          : currentOrganization?.id;
        if (orgId) {
          navigate(`/organizations/${orgId}`);
        } else {
          navigate("/");
        }
      } finally {
        setLoading(false);
      }
    };

    if (user) {
      checkOwnership();
    } else {
      setLoading(false);
    }
  }, [organizationId, currentOrganization, user, navigate]);

  if (loading || isOwner === null) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!isOwner) {
    return null;
  }

  return <>{children}</>;
};
