class UsersController < ApplicationController
  def new
    @user = User.new
    @invitation_token = params[:invitation_token]
  end

  def create
    @user = User.new(user_params)
    @invitation_token = params[:invitation_token]

    if @user.save
      log_in @user

      # Handle invitation acceptance if token is provided
      if @invitation_token.present?
        invitation = OrganizationInvitation.find_by(token: @invitation_token)
        if invitation && !invitation.accepted? && !invitation.expired?
          invitation.accept!(@user)
          flash[:success] = "Welcome to Chat App, #{@user.name}! You've joined #{invitation.organization.name}."
          redirect_to chat_rooms_path
        else
          flash[:success] = "Welcome to Chat App, #{@user.name}!"
          redirect_to onboarding_organizations_path
        end
      else
        flash[:success] = "Welcome to Chat App, #{@user.name}!"
        redirect_to onboarding_organizations_path
      end
    else
      render :new
    end
  end

  private

  def user_params
    params.require(:user).permit(:name, :email, :password, :password_confirmation)
  end
end
