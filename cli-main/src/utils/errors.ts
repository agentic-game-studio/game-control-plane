import Axios from 'axios'

import {HandledError} from '@cli/types/index.js'

import {getShortUUID} from './uuid.js'

export function isNetworkError(exception: unknown) {
  if (!Axios.isAxiosError(exception)) return false
  return ['ECONNABORTED', 'ERR_NETWORK'].includes(`${exception.code}`)
}

function errorResponse(error: unknown) {
  if (!error || typeof error !== 'object' || !('response' in error)) return undefined
  const {response} = error
  return response && typeof response === 'object' ? response : undefined
}

// Util to extract API error messages if present
export function getErrorMessage(error: unknown) {
  if (isNetworkError(error)) return 'Please check your internet connection.'

  try {
    const response = errorResponse(error)
    const data = response && 'data' in response ? response.data : undefined
    const validation = Array.isArray(data)
      ? data.map(issue => {
          if (issue && typeof issue === 'object' && 'message' in issue) return `Error - ${issue.message}`
          return String(issue)
        }).join(' ')
      : ''
    const apiError = data && typeof data === 'object' && 'error' in data ? data.error : ''
    const message = [apiError, validation].filter(Boolean).join(' ')
    if (message) return message
    if (error && typeof error === 'object' && 'message' in error) return String(error.message)
  } catch {
    // A malformed response body can fail string conversion. Use the original error below.
  }

  return error ? String(error) : 'Error'
}

// Converts any error into a HandledError with a user-friendly message, if possible
export function toHandledError(error: unknown, context: {projectId?: string} = {}) {
  if (isNetworkError(error)) {
    return new HandledError('Please check your internet connection.')
  }

  const {projectId} = context || {}
  const response = errorResponse(error)
  const statusCode = (response && 'status' in response && response.status) ||
    (error && typeof error === 'object' && 'status' in error && error.status)

  switch (statusCode) {
    case 404: {
      const msg = projectId
        ? `Game "${getShortUUID(projectId)}" not found. You may not have access to this game.\nRun \`shipthis game list\` to see your games.`
        : 'Requested resource not found.'
      return new HandledError(msg)
    }
    case 401:
      return new HandledError(`Unauthorized. Please run \`shipthis login\` to log in.`)
    case 500:
      return new HandledError(`Server error. Please try again later.`)
    default:
      return error
  }
}
