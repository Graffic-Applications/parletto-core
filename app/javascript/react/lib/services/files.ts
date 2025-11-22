import api from '../api';

export interface FileUpload {
  id: number;
  filename: string;
  content_type: string;
  byte_size: number;
  url: string;
  created_at: string;
}

export const filesService = {
  upload: (organizationId: number, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post<{ success: true; file: FileUpload; url: string }>(
      `/api/v1/organizations/${organizationId}/files`,
      formData
    );
  },

  delete: (organizationId: number, fileId: number) =>
    api.delete<{ success: true }>(`/api/v1/organizations/${organizationId}/files/${fileId}`),

  download: (organizationId: number, fileId: number) =>
    api.get(`/api/v1/organizations/${organizationId}/files/${fileId}/download`),
};

