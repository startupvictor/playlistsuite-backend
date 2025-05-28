// server.js
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const spotifyPreviewFinder = require('spotify-preview-finder');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3000;

// Spotify API credentials from .env file
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;

// Main function to extract tracks from a playlist
async function extractPlaylistTracks(playlistId) {
  try {
    // Step 1: Get access token
    const token = await getSpotifyAccessToken();
    
    // Step 2: Extract all tracks with pagination
    const allTracks = await getAllPlaylistTracks(playlistId, token);
    
    // Step 3: Process and format the tracks data (with preview URLs)
    const formattedTracks = await formatTracksData(allTracks);
    
    console.log(`Successfully extracted ${formattedTracks.length} tracks from playlist ${playlistId}`);
    return formattedTracks;
  } catch (error) {
    console.error('Error extracting playlist tracks:', error.message);
    if (error.response) {
      console.error('API Error Details:', error.response.data);
    }
    throw error;
  }
}

// Get Spotify API access token
async function getSpotifyAccessToken() {
  try {
    const response = await axios({
      method: 'post',
      url: 'https://accounts.spotify.com/api/token',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')
      },
      data: 'grant_type=client_credentials'
    });
    
    return response.data.access_token;
  } catch (error) {
    console.error('Error getting Spotify access token:', error.message);
    throw error;
  }
}

// Get all tracks from a playlist with pagination
async function getAllPlaylistTracks(playlistId, token) {
  const limit = 100; // Maximum number of tracks per request
  let offset = 0;
  let hasMoreTracks = true;
  let allTracks = [];
  
  console.log('Fetching playlist tracks with pagination...');
  
  while (hasMoreTracks) {
    try {
      const response = await axios({
        method: 'get',
        url: `https://api.spotify.com/v1/playlists/${playlistId}/tracks`,
        headers: {
          'Authorization': `Bearer ${token}`
        },
        params: {
          limit: limit,
          offset: offset,
          fields: 'items(added_at,track(id,name,duration_ms,preview_url,album(id,name,images),artists)),next,total'
        }
      });
      
      const { items, next, total } = response.data;
      allTracks = [...allTracks, ...items];
      
      console.log(`Fetched ${allTracks.length} of ${total} tracks (offset: ${offset})`);
      
      if (next) {
        offset += limit;
      } else {
        hasMoreTracks = false;
      }
    } catch (error) {
      console.error(`Error fetching tracks at offset ${offset}:`, error.message);
      throw error;
    }
  }
  
  return allTracks;
}

// Format tracks data according to requirements and find preview URLs
async function formatTracksData(tracks) {
  console.log('Formatting track data and fetching missing preview URLs...');
  
  const formattedTracks = [];
  
  // Process tracks one by one to get preview URLs for those with missing previews
  for (let i = 0; i < tracks.length; i++) {
    const item = tracks[i];
    const track = item.track;
    
    // Get highest quality album image
    const albumImages = track.album.images;
    const highestQualityImage = albumImages.length > 0 ? 
      albumImages.reduce((prev, current) => (prev.height > current.height) ? prev : current) : 
      { url: null };
    
    let previewUrl = track.preview_url;
    
    // If preview URL is null, try to find it using spotify-preview-finder
    if (!previewUrl) {
      try {
        console.log(`Finding preview URL for "${track.name}" by ${track.artists[0].name} (${i+1}/${tracks.length})...`);
        const searchQuery = `${track.name} ${track.artists[0].name}`;
        const previewResult = await spotifyPreviewFinder(searchQuery, 1);
        
        if (previewResult.success && previewResult.results.length > 0 && 
            previewResult.results[0].previewUrls.length > 0) {
          previewUrl = previewResult.results[0].previewUrls[0];
          console.log(`Found preview URL for "${track.name}"`);
        } else {
          console.log(`No preview URL found for "${track.name}"`);
        }
      } catch (error) {
        console.error(`Error finding preview URL for "${track.name}":`, error.message);
      }
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    
    formattedTracks.push({
      date_added: new Date(item.added_at).toISOString(),
      album_img: highestQualityImage.url,
      album_name: track.album.name,
      album_id: track.album.id,
      artist_name: track.artists[0].name,
      artist_id: track.artists[0].id,
      duration_ms: track.duration_ms,
      id: track.id,
      preview_url: previewUrl,
      title: track.name
    });
  }
  
  return formattedTracks;
}

// Set up API endpoints
app.get('/', (req, res) => {
  res.send('Spotify Playlist Extractor API. Use /playlist/:id to extract tracks from a playlist.');
});

// Endpoint to extract tracks from a playlist
app.get('/playlist/:id', async (req, res) => {
  const playlistId = req.params.id;
  
  if (!playlistId) {
    return res.status(400).json({ 
      success: false, 
      error: 'Missing playlist ID' 
    });
  }
  
  console.log(`Processing request for playlist: ${playlistId}`);
  
  try {
    const tracks = await extractPlaylistTracks(playlistId);
    return res.json({ 
      success: true, 
      playlist_id: playlistId,
      track_count: tracks.length,
      tracks: tracks 
    });
  } catch (error) {
    console.error('Error processing request:', error.message);
    return res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});


app.get('/track/preview', async (req, res) => {
  const { title, artist } = req.query;
  
  if (!title || !artist) {
    return res.status(400).json({ 
      success: false, 
      error: 'Missing required parameters: title and artist are required' 
    });
  }
  
  console.log(`Finding preview URL for track: "${title}" by ${artist}`);
  
  try {
    // Use spotify-preview-finder to get the preview URL
    const searchQuery = `${title} ${artist}`;
    const previewResult = await spotifyPreviewFinder(searchQuery, 1);
    
    if (previewResult.success && previewResult.results.length > 0 && 
        previewResult.results[0].previewUrls.length > 0) {
      const previewUrl = previewResult.results[0].previewUrls[0];
      console.log(`Found preview URL for "${title}" by ${artist}`);
      
      return res.json({
        success: true,
        track_title: title,
        artist: artist,
        preview_url: previewUrl
      });
    } else {
      console.log(`No preview URL found for "${title}" by ${artist}`);
      return res.status(404).json({
        success: false,
        track_title: title,
        artist: artist,
        error: 'No preview URL found for this track'
      });
    }
  } catch (error) {
    console.error(`Error finding preview URL for "${title}" by ${artist}:`, error.message);
    return res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});




// Start the server
app.listen(PORT, () => {
  console.log(`Spotify Playlist Extractor API running on port ${PORT}`);
  console.log(`Try accessing: http://localhost:${PORT}/playlist/YOUR_PLAYLIST_ID`);
});

// Command line interface for direct usage
if (require.main === module && process.argv.length > 2 && process.argv[2] === '--cli') {
  const playlistId = process.argv[3];
  
  if (!playlistId) {
    console.error('Please provide a Spotify playlist ID as an argument');
    console.log('Usage: node server.js --cli <playlist_id>');
    process.exit(1);
  }
  
  console.log(`CLI Mode: Extracting tracks from playlist: ${playlistId}`);
  extractPlaylistTracks(playlistId)
    .then((tracks) => {
      console.log(JSON.stringify(tracks, null, 2));
      console.log(`Total tracks: ${tracks.length}`);
      console.log('Extraction completed successfully');
      process.exit(0);
    })
    .catch(err => {
      console.error('Extraction failed:', err.message);
      process.exit(1);
    });
}