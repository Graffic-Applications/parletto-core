module Api
  module V1
    # The current user's own sidebar sections in the current organization
    # (PCORE-241). Another user's section is a 404, like one that doesn't exist.
    class SidebarSectionsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_sidebar_section, only: [ :update, :destroy ]

      def index
        render json: { sidebar_sections: sidebar_sections.ordered.map { |section| section_json(section) } }
      end

      # POST with sidebar_section: { name }; it goes last
      def create
        section = sidebar_sections.create!(user: current_user, name: section_params[:name])
        render json: { sidebar_section: section_json(section) }, status: :created
      end

      # PATCH with any of name, collapsed and position (0-based index among
      # the user's sections; the others move to make room)
      def update
        @sidebar_section.update!(section_params.slice(:name, :collapsed))
        @sidebar_section.move_to!(section_params[:position]) if section_params.key?(:position)
        render json: { sidebar_section: section_json(@sidebar_section) }
      end

      # Its channels and DMs go back to Channels and Direct messages
      def destroy
        @sidebar_section.destroy!
        render json: { success: true }
      end

      private

      def sidebar_sections
        current_user.sidebar_sections.where(organization: current_organization)
      end

      def set_sidebar_section
        @sidebar_section = sidebar_sections.find(params[:id])
      end

      def section_params
        params.fetch(:sidebar_section, {}).permit(:name, :collapsed, :position)
      end

      def section_json(section)
        { id: section.id, name: section.name, position: section.position, collapsed: section.collapsed }
      end
    end
  end
end
