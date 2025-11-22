class UsersController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]

  def new
    @user = User.new
    @invitation_token = params[:invitation_token]
    render html: "", layout: "react"
  end

  def create
    @user = User.new(user_params)
    @invitation_token = params[:invitation_token]

    if @user.save
      start_new_session_for @user

      # Handle invitation acceptance if token is provided
      redirect_url = if @invitation_token.present?
        invitation = OrganizationInvitation.find_by(token: @invitation_token)
        if invitation && !invitation.accepted? && !invitation.expired?
          invitation.accept!(@user)
          channels_path
        else
          onboarding_organizations_path
        end
      else
        onboarding_organizations_path
      end

      respond_to do |format|
        format.html do
          flash[:success] = "Welcome to Parletto, #{@user.name}!"
          redirect_to redirect_url
        end
        format.json do
          render json: {
            success: true,
            user: @user,
            redirect_url: redirect_url,
            message: "Welcome to Parletto, #{@user.name}!"
          }
        end
      end
    else
      respond_to do |format|
        format.html { render :new, layout: "react" }
        format.json { render json: { success: false, errors: @user.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  private

  def user_params
    params.require(:user).permit(:name, :email, :password, :password_confirmation)
  end
end
