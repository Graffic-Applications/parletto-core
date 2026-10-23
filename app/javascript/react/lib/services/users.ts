import api from '../api';

export interface User {
  id: number;
  name: string;
  email: string;
  description?: string;
  photo_url?: string;
  show_link_previews?: boolean;
  can_create_organization?: boolean;
  created_at: string;
  updated_at: string;
}

export const usersService = {
  current: () => api.get<{ user: User }>('/api/v1/users/current'),

  update: (data: {
    name?: string;
    email?: string;
    description?: string;
    show_link_previews?: boolean;
  }) =>
    api.patch<{ success: true; user: User }>('/api/v1/users/current', data),

  uploadPhoto: (file: File) => {
    const formData = new FormData();
    formData.append('photo', file);
    return api.post<{ success: true; photo_url: string }>('/api/v1/users/current/photo', formData);
  },
};

