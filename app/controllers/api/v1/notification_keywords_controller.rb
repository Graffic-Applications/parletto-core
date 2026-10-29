module Api
  module V1
    # The current user's notification keywords (PCORE-253). They are the
    # user's own, in every organization; another user's keyword is a 404.
    class NotificationKeywordsController < BaseController
      before_action :require_login

      def index
        render json: { notification_keywords: keywords.order(:keyword).map { |keyword| keyword_json(keyword) } }
      end

      # POST with notification_keyword: { keyword }
      def create
        keyword = keywords.new(keyword: params.dig(:notification_keyword, :keyword).to_s)
        if keyword.save
          render json: { notification_keyword: keyword_json(keyword) }, status: :created
        else
          render json: { errors: keyword.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def destroy
        keywords.find(params[:id]).destroy!
        render json: { success: true }
      end

      private

      def keywords
        current_user.notification_keywords
      end

      def keyword_json(keyword)
        { id: keyword.id, keyword: keyword.keyword }
      end
    end
  end
end
