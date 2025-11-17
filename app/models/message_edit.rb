class MessageEdit < ApplicationRecord
  belongs_to :message
  has_rich_text :content

  validates :edited_at, presence: true

  scope :ordered, -> { order(edited_at: :desc) }
end


