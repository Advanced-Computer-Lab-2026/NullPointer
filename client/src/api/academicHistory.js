import http from './http';

const base = (ref) => `/academic-history/${encodeURIComponent(ref)}`;

// GET /api/academic-history/:ref -> history (REQ-054). ref = 'me' or a student ID.
export const getAcademicHistory = (ref) => http.get(base(ref)).then((res) => res.data.data);

// GET /api/academic-history/:ref/transcript?academicYear= -> one year's transcript (REQ-055)
export const getTranscript = (ref, academicYear) =>
  http.get(`${base(ref)}/transcript`, { params: { academicYear } }).then((res) => res.data.data);

// GET /api/academic-history/:ref/transcript/pdf -> saves the PDF in the browser (REQ-056)
export async function downloadTranscriptPdf(ref, academicYear) {
  let response;
  try {
    response = await http.get(`${base(ref)}/transcript/pdf`, {
      params: { academicYear },
      responseType: 'blob',
    });
  } catch (error) {
    // An error body arrives as a Blob too: turn it back into JSON so getErrorMessage can read it.
    if (error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // keep the original error
      }
    }
    throw error;
  }
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = `transcript-${academicYear.replace('/', '-')}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// GET /api/academic-history/:ref/mandatory-candidates -> { student, courses } (REQ-061, advisor and coordinator)
export const getMandatoryCandidates = (ref) =>
  http.get(`${base(ref)}/mandatory-candidates`).then((res) => res.data.data);
