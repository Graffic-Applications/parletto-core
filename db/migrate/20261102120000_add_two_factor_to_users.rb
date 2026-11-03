class AddTwoFactorToUsers < ActiveRecord::Migration[8.1]
  def change
    # Two-factor sign-in (PCORE-271). The secret is Active Record encrypted;
    # it's set when setup starts and only counts once otp_enabled_at is set.
    add_column :users, :otp_secret, :text
    add_column :users, :otp_enabled_at, :datetime
    # Unix time of the last accepted code, so it can't be used again
    add_column :users, :otp_last_used_at, :bigint
    # JSON array of SHA-256 digests of the unused recovery codes
    add_column :users, :otp_recovery_code_digests, :text
  end
end
