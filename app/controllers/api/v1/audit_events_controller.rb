module Api
  module V1
    # The audit log of the current organization (PCORE-233), owners only.
    # Newest first, PAGE_SIZE at a time; pass next_before as before for older ones.
    # Optional kind (a key of AuditEvent::KINDS) and actor_id narrow it (PCORE-289).
    class AuditEventsController < BaseController
      PAGE_SIZE = 50

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner

      def index
        kind = params[:kind].presence
        if kind && !AuditEvent::KINDS.key?(kind)
          return render(json: { error: "Unknown kind" }, status: :unprocessable_entity)
        end

        # Filtered by kind and actor (PCORE-289); next_before pages within that
        events = current_organization.audit_events
          .filtered(kind: kind, actor_id: params[:actor_id].presence)
          .newest_first.includes(:actor, :target)

        if params[:before].present?
          cursor = parse_cursor(params[:before])
          return render(json: { error: "Invalid cursor" }, status: :bad_request) unless cursor

          events = events.before_cursor(**cursor)
        end

        page = events.limit(PAGE_SIZE + 1).to_a
        has_more = page.length > PAGE_SIZE
        page = page.first(PAGE_SIZE)

        render json: {
          audit_events: page.map { |event| event_json(event) },
          has_more: has_more,
          next_before: has_more ? cursor_for(page.last) : nil
        }
      end

      private

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can view the audit log" ] }, status: :forbidden
      end

      # "<created_at, ISO 8601 with microseconds>_<id>", as for mentions
      def cursor_for(event)
        "#{event.created_at.utc.iso8601(6)}_#{event.id}"
      end

      def parse_cursor(value)
        time, id = value.to_s.split("_", 2)
        return nil unless id&.match?(/\A\d+\z/)

        { created_at: Time.iso8601(time), id: id.to_i }
      rescue ArgumentError
        nil
      end

      def event_json(event)
        {
          id: event.id,
          action: event.action,
          actor: { id: event.actor.id, name: event.actor.name },
          target: target_json(event),
          metadata: event.metadata,
          created_at: event.created_at.iso8601
        }
      end

      # Users are anonymized rather than deleted, so a deleted user shows as
      # "Deleted user". Channels show the name they had when the event happened.
      def target_json(event)
        return nil unless event.target_type

        name = case event.target
        when User then event.target.name
        when Channel then event.metadata["name"] || event.target.name
        when Bot then event.metadata["name"] || event.target.name
        # Deleted outgoing webhooks (PCORE-272) are gone, so only their name is left
        else event.metadata["name"]
        end
        { type: event.target_type, id: event.target_id, name: name }
      end
    end
  end
end
