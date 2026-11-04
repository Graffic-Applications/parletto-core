module Api
  module V1
    # The audit log of the current organization (PCORE-233), owners only.
    # Newest first, PAGE_SIZE at a time; pass next_before as before for older ones.
    # Optional kind (a key of AuditEvent::KINDS) and actor_id narrow it (PCORE-289),
    # as do from and to (PCORE-311): YYYY-MM-DD, whole days in UTC, inclusive.
    # /api/v1/audit_events.csv is the whole filtered log as a download
    # (PCORE-291, see AuditLogCsv), for the session only: bots get 403. Each
    # download is recorded as audit_log_exported (PCORE-303).
    class AuditEventsController < BaseController
      PAGE_SIZE = 50

      skip_before_action :ensure_json_request, if: -> { request.format.csv? }

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner

      def index
        kind = params[:kind].presence
        if kind && !AuditEvent::KINDS.key?(kind)
          return render(json: { error: "Unknown kind" }, status: :unprocessable_entity)
        end
        from, to = parse_date(params[:from]), parse_date(params[:to])
        if from == :invalid || to == :invalid || (from && to && to < from)
          return render(json: { error: "Invalid date" }, status: :unprocessable_entity)
        end
        return send_csv(kind, from, to) if request.format.csv?

        # Filtered by kind, actor (PCORE-289) and dates (PCORE-311); next_before
        # pages within that
        events = current_organization.audit_events
          .filtered(kind: kind, actor_id: params[:actor_id].presence, from: from, to: to)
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

      # A YYYY-MM-DD date, nil when blank, :invalid otherwise
      def parse_date(value)
        return nil if value.blank?
        return :invalid unless value.is_a?(String) && value.match?(/\A\d{4}-\d{2}-\d{2}\z/)

        Date.strptime(value, "%Y-%m-%d")
      rescue Date::Error
        :invalid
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
          actor: { id: event.actor.id, name: event.actor_name },
          target: target_json(event),
          metadata: event.metadata,
          created_at: event.created_at.iso8601
        }
      end

      def target_json(event)
        return nil unless event.target_type

        { type: event.target_type, id: event.target_id, name: event.target_name }
      end

      # The whole filtered log as CSV (PCORE-291), streamed. Last-Modified
      # keeps Rack::ETag from reading it all first to hash it.
      def send_csv(kind, from, to)
        csv = AuditLogCsv.new(organization: current_organization, exported_by: current_user, kind: kind,
          actor_id: params[:actor_id].presence, from: from, to: to)
        headers["Content-Type"] = "text/csv; charset=utf-8"
        headers["Content-Disposition"] = ActionDispatch::Http::ContentDisposition.format(disposition: "attachment", filename: csv.filename)
        headers["Cache-Control"] = "no-store"
        headers["Last-Modified"] = Time.current.httpdate
        headers["X-Accel-Buffering"] = "no"
        self.response_body = csv
      end
    end
  end
end
