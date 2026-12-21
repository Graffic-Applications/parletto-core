class UsersController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]
  rate_limit to: 5, within: 10.minutes, only: :create, with: -> { too_many_signups }

  def new
    @user = User.new
    @invitation_token = params[:invitation_token]
    @signup_invitation = SignupPolicy.active_invitation(@invitation_token)
    @signup_join_link = SignupPolicy.join_link(params[:join_token])
    # A fresh install: the page also names the first workspace
    @first_run = FirstRun.pending?
    render html: "", layout: "react"
  end

  def create
    @user = User.new(user_params)
    @invitation_token = params[:invitation_token]
    @signup_invitation = SignupPolicy.active_invitation(@invitation_token)
    @join_token = params[:join_token]
    join_link = SignupPolicy.join_link(@join_token)

    # The first-run page sends the workspace too
    return create_first_account if params[:organization].present?

    if SignupPolicy.invitation_required? && !SignupPolicy.invitation_for(@invitation_token, @user.email) && !join_link
      return invitation_required
    end

    if @user.save
      start_new_session_for @user

      # Accept the invitation the token is for, when it was sent to this email,
      # or join through the shareable invite link
      invitation = SignupPolicy.invitation_for(@invitation_token, @user.email)
      message = "Welcome to Parletto, #{@user.name}!"
      redirect_url = begin
        if invitation&.accept!(@user)
          channels_path
        elsif join_link&.join!(@user)
          remember_current_organization(join_link.organization)
          organization_organization_root_path(join_link.organization)
        else
          onboarding_organizations_path
        end
      rescue MembershipPolicy::Denied => e
        # The account stays; the organization's limit is said on the onboarding page
        message = "Welcome to Parletto, #{@user.name}! #{e.message}"
        onboarding_organizations_path
      end

      respond_to do |format|
        format.html do
          flash[:success] = message
          redirect_to redirect_url
        end
        format.json do
          render json: {
            success: true,
            user: signed_up_user_json,
            redirect_url: redirect_url,
            message: message
          }
        end
      end
    else
      # For security, avoid revealing whether an email is already in use
      error_messages = @user.errors.full_messages

      if @user.errors.of_kind?(:email, :taken)
        # Remove any email-taken style messages and replace with a generic one
        filtered_messages = error_messages.reject do |msg|
          msg.downcase.include?("has already been taken") || msg.downcase.include?("already in use")
        end
        error_messages = filtered_messages << "email/password combination is unavailable"
      end

      respond_to do |format|
        format.html { render :new, layout: "react" }
        format.json { render json: { success: false, errors: error_messages }, status: :unprocessable_entity }
      end
    end
  end

  private

  # The sign-up page only reads redirect_url; an explicit list keeps the rest
  # of the row (password hash, two-factor columns) on the server.
  def signed_up_user_json
    @user.as_json(only: %i[id name email])
  end

  def create_first_account
    organization = Organization.new(params.require(:organization).permit(:name))

    if FirstRun.set_up(@user, organization)
      WelcomeMessages.post_organization_created(user: @user, organization: organization)
      start_new_session_for @user
      remember_current_organization(organization)
      # Deep links opened before setup belong to no one yet
      session.delete(:return_to_after_authenticating)
      # The dashboard with the "Get started" card. The organization root is
      # the same page on a desktop, but the channel list on a phone.
      redirect_url = organization_organization_home_path(organization)
      message = "Welcome to #{organization.name}, #{@user.name}! You're the admin of this server."

      respond_to do |format|
        format.html do
          flash[:success] = message
          redirect_to redirect_url
        end
        format.json { render json: { success: true, user: signed_up_user_json, redirect_url: redirect_url, message: message } }
      end
    else
      # Nobody exists yet, so an email can't be taken: show the errors as they are
      error_messages = @user.errors.full_messages +
        organization.errors.full_messages.map { |message| "Workspace #{message[0].downcase}#{message[1..]}" }

      respond_to do |format|
        format.html { redirect_to signup_path, alert: error_messages.to_sentence }
        format.json { render json: { success: false, errors: error_messages }, status: :unprocessable_entity }
      end
    end
  rescue FirstRun::AlreadySetUp
    respond_to do |format|
      format.html { redirect_to new_session_path, alert: FirstRun::ALREADY_SET_UP_MESSAGE }
      format.json { render json: { success: false, errors: [ FirstRun::ALREADY_SET_UP_MESSAGE ] }, status: :conflict }
    end
  end

  def invitation_required
    # The visitor used a valid invitation link with another email: say so
    message = if @signup_invitation
      SignupPolicy.invitation_email_mismatch_message(@signup_invitation)
    elsif @join_token.present?
      OrganizationJoinLink::INVALID_MESSAGE
    else
      SignupPolicy::INVITATION_REQUIRED_MESSAGE
    end

    respond_to do |format|
      format.html { redirect_to signup_path(invitation_token: @invitation_token.presence, join_token: @join_token.presence), alert: message }
      format.json { render json: { success: false, errors: [ message ] }, status: :forbidden }
    end
  end

  def too_many_signups
    respond_to do |format|
      format.html { redirect_to signup_path, alert: "Try again later." }
      format.json { render json: { success: false, errors: [ "Try again later." ] }, status: :too_many_requests }
    end
  end

  def user_params
    params.require(:user).permit(:name, :email, :password, :password_confirmation)
  end
end
