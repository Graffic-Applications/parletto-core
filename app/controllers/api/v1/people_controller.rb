module Api
  module V1
    # The People directory (PCORE-255): every active member of the current
    # organization, by name, for any member to browse. ?q= matches the name
    # or the title. Emails go to owners only, as in Settings → Members.
    # Custom status and presence come from PresenceChannel, not from here.
    class PeopleController < BaseController
      PER_PAGE = 50

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /api/v1/people?q=&page=N
      def index
        page = [ params[:page].to_i, 1 ].max
        people = people_scope
          .order(Arel.sql("LOWER(users.name)"), :id)
          .offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1)
          .includes(photo_attachment: :blob)
          .to_a
        has_more = people.size > PER_PAGE
        people = people.first(PER_PAGE)
        include_email = current_user.owner_of?(current_organization)

        render json: {
          people: people.map { |person| person_json(person, include_email: include_email) },
          page: page,
          has_more: has_more
        }
      end

      private

      def people_scope
        scope = current_organization.users.active
        query = params[:q].to_s.squish.downcase
        return scope if query.empty?

        pattern = "%#{User.sanitize_sql_like(query)}%"
        scope.where("LOWER(users.name) LIKE :q OR LOWER(COALESCE(users.title, '')) LIKE :q", q: pattern)
      end

      def person_json(user, include_email:)
        json = {
          id: user.id,
          name: user.name,
          title: user.title,
          pronouns: user.pronouns,
          description: user.description,
          time_zone: user.time_zone,
          photo_url: user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil
        }
        json[:email] = user.email if include_email
        json
      end
    end
  end
end
