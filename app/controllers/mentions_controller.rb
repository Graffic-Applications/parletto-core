class MentionsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  def index
    # Fetch all mentions for current_user in current_organization
    # Join with messages and channels to filter by organization
    @mentions = Mention
      .joins(message: :channel)
      .where(user_id: current_user.id)
      .where(channels: { organization_id: current_organization.id })
      .includes(message: [ :user, :channel ])
      .order(created_at: :desc)
    render html: "", layout: "react"
  end
end
