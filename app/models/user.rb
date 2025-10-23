class User < ApplicationRecord
  has_secure_password
  
  has_many :messages, dependent: :destroy
  has_many :chat_rooms, through: :messages
  
  validates :name, presence: true, length: { minimum: 2, maximum: 50 }
  validates :email, presence: true, uniqueness: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :password, presence: true, length: { minimum: 6 }, on: :create
  validates :password_confirmation, presence: true, on: :create
end
